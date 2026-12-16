import warnings
from dataclasses import dataclass
from io import BytesIO
from typing import Literal

from PIL import Image, ImageCms, ImageOps, UnidentifiedImageError

# The only decoders an upload can reach.
ACCEPTED_FORMATS = ("JPEG", "PNG", "WEBP")

# Checked from the header before decoding, against decompression bombs.
MAX_PIXELS = 50_000_000

AVATAR_SIZE = 400
STORY_MAX_SIDE = 1440

_QUALITY = 85
_METHOD = 4

Purpose = Literal["avatar", "story"]


class ImageError(Exception):
    status_code = 422
    detail = "The file could not be used as a picture."


class UnreadableImageError(ImageError):
    detail = "The file is not a JPEG, PNG or WebP picture that can be read."


class TooManyPixelsError(ImageError):
    detail = f"The picture is larger than {MAX_PIXELS // 1_000_000} megapixels."


class ImageTooLargeError(ImageError):
    status_code = 413
    detail = "The file is too large."


@dataclass(frozen=True)
class Picture:
    data: bytes
    width: int
    height: int


def make_picture(upload: bytes, purpose: Purpose) -> Picture:
    try:
        with warnings.catch_warnings():
            # Pillow warns by its own limit, but MAX_PIXELS is the one that applies.
            warnings.simplefilter("ignore", Image.DecompressionBombWarning)
            opened = Image.open(BytesIO(upload), formats=ACCEPTED_FORMATS)
        with opened as image:
            width, height = image.size
            if width < 1 or height < 1:
                raise UnreadableImageError
            if width * height > MAX_PIXELS:
                raise TooManyPixelsError
            image.draft("RGB", _decoded_size(width, height, purpose))
            image.load()
            picture = _redraw(image, purpose)
    except ImageError:
        raise
    except Image.DecompressionBombError:
        raise TooManyPixelsError from None
    except (
        UnidentifiedImageError,
        OSError,
        SyntaxError,
        ValueError,
        EOFError,
    ):
        raise UnreadableImageError from None

    out = BytesIO()
    picture.save(out, "WEBP", quality=_QUALITY, method=_METHOD)
    return Picture(out.getvalue(), *picture.size)


def _decoded_size(width: int, height: int, purpose: Purpose) -> tuple[int, int]:
    if purpose == "avatar":
        return AVATAR_SIZE, AVATAR_SIZE
    scale = min(1.0, STORY_MAX_SIDE / max(width, height))
    return max(1, round(width * scale)), max(1, round(height * scale))


def _redraw(image: Image.Image, purpose: Purpose) -> Image.Image:
    image = ImageOps.exif_transpose(image)
    image = _in_srgb(image)
    if purpose == "avatar":
        image = ImageOps.fit(
            image, (AVATAR_SIZE, AVATAR_SIZE), Image.Resampling.LANCZOS
        )
    else:
        image.thumbnail((STORY_MAX_SIDE, STORY_MAX_SIDE), Image.Resampling.LANCZOS)
    # A new image, so EXIF, XMP, comments and the profile stay behind.
    clean = Image.new(image.mode, image.size)
    clean.paste(image)
    return clean


def _in_srgb(image: Image.Image) -> Image.Image:
    has_alpha = image.mode in ("RGBA", "LA", "PA") or (
        image.mode == "P" and "transparency" in image.info
    )
    mode = "RGBA" if has_alpha else "RGB"
    profile = image.info.get("icc_profile")
    if profile:
        try:
            source = ImageCms.ImageCmsProfile(BytesIO(profile))
            converted = ImageCms.profileToProfile(
                image if image.mode in ("RGB", "RGBA", "CMYK") else image.convert(mode),
                source,
                ImageCms.createProfile("sRGB"),
                outputMode=mode,
            )
            if converted is not None:
                return converted
        except (ImageCms.PyCMSError, OSError, ValueError, TypeError):
            pass
    return image.convert(mode)
