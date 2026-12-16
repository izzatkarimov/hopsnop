import facts from "./facts.json";

/* The privacy notice at /privacy. Every period comes from facts.json, which
   backend/tests/test_privacy_notice.py checks against the code and deployment. */

export type Inline = string | { placeholder: string } | { href: string; text: string };

export type Block =
  | { kind: "paragraph"; text: Inline[] }
  | { kind: "list"; items: Inline[][] }
  | { kind: "table"; caption: string; head: [string, string]; rows: [string, string][] };

export type Section = { id: string; title: string; blocks: Block[] };

export const LAST_UPDATED = "2026-12-16";
export const MINIMUM_AGE = 16;

const { settings: s, code: c, deployment: d } = facts;

const CONTACT = { href: "mailto:izzatcodes@gmail.com", text: "izzatcodes@gmail.com" };
const HOSTING = "Hetzner Online GmbH";
const RESEND_TERMS =
  "Resend is a US company. Transfers to it are covered by the EU Standard Contractual Clauses in its Data Processing Addendum.";
// Shown marked on the page until filled in.
const OFFSITE = { placeholder: "OFF-SITE STORAGE PROVIDER" };

const p = (...text: Inline[]): Block => ({ kind: "paragraph", text });
const list = (...items: (Inline | Inline[])[]): Block => ({
  kind: "list",
  items: items.map((item) => (Array.isArray(item) ? item : [item])),
});

function count(n: number, unit: string): string {
  return `${n} ${unit}${n === 1 ? "" : "s"}`;
}

export const BACKUP_SENTENCE = `Backups are deleted before they are ${d.backup_keep_days} days old, provided one runs every day.`;

// offsite_copies goes true at launch, once the off-site copy runs (deploy/README.md, Off-site copy).
const OFFSITE_RECIPIENTS: Inline[][] = d.offsite_copies
  ? [[OFFSITE, ", which stores an encrypted copy of the backups, in the EU. It doesn't have the key, so it can't read them."]]
  : [];
const OFFSITE_SENTENCE: Inline[] = d.offsite_copies
  ? ["An encrypted copy of each backup is also kept with ", OFFSITE, " in the EU, and deleted in the same way."]
  : ["There are no copies of the backups anywhere else."];

export const SECTIONS: Section[] = [
  {
    id: "in-short",
    title: "In short",
    blocks: [
      p(
        "This notice says what Hopsnop does with your personal data, why, and for how long. It describes what the software and its server actually do.",
      ),
      list(
        "Your profile, posts and replies, and who you follow are public.",
        "Hopsnop keeps what the service needs, and deletes the rest on a schedule.",
        "No ads, no analytics, no trackers, and one cookie, to keep you logged in.",
        "You can download your data, correct your profile and delete your account at any time, in Settings.",
      ),
    ],
  },
  {
    id: "who",
    title: "Who is responsible",
    blocks: [
      p(
        "Hopsnop is run by Izzat Karimov as a diploma project. He is the controller of your personal data under the General Data Protection Regulation (GDPR).",
      ),
      p("Contact: ", CONTACT, ". Write there about anything in this notice, including the rights below."),
    ],
  },
  {
    id: "collected",
    title: "What Hopsnop collects",
    blocks: [
      list(
        "Your account: username, email address, display name, and your password, which is stored only as an Argon2 hash, never as itself; when the account was created and last changed, and when your email address was verified.",
        "Your profile: bio and photo. A photo is redrawn from its pixels when you upload it (a 400 × 400 square for a profile photo), so the location, camera and time that a phone writes into a picture are never stored.",
        "Posts and replies: their text, and when they were written and edited.",
        "Likes, reposts and follows: who liked or reposted which post, who follows whom, and when.",
        "Stories: the picture, redrawn the same way with its longer side at most 1440 pixels, its caption, and when it was posted; and who viewed it, and when.",
        `Sessions: for each login, when it started, when it was last used (noted at most every ${count(s.session_last_used_interval_seconds / 60, "minute")}), when it expires or ended, and a random token stored only as a hash.`,
        "Email links: the links that verify an address or reset a password, stored only as hashes, with when each was sent, used and expires.",
        "Two-factor login, if you turn it on: the secret your authenticator app uses, encrypted; your recovery codes, only as keyed hashes; the last code used, so that no code works twice; and, while you log in, a short-lived challenge, as a hash.",
        "Rate-limit counters: to slow down password guessing and abuse, Hopsnop counts requests per IP address, per username or email address typed at login, and per account. A counter holds a number and a keyed hash of what it counts, not the address or name itself.",
        "Email records: for each email sent, a keyed hash of the recipient's address and of the IP address that asked for it, to limit how many emails one address and one device can cause in a day.",
      ),
    ],
  },
  {
    id: "not-collected",
    title: "What Hopsnop doesn't collect",
    blocks: [
      list(
        "No IP address, browser or device is stored with your account or your sessions.",
        "No access log: the servers write no line per request, so there is no record of who opened which page, or from where. Errors and warnings are logged.",
        "No analytics, tracking or advertising, and no scripts, fonts or images from anyone else: everything the pages load comes from Hopsnop.",
        "No profiling and no automated decisions about you: For you shows every post, newest first.",
      ),
    ],
  },
  {
    id: "public",
    title: "What is public",
    blocks: [
      p("Hopsnop has no private accounts. Anyone, signed in or not, can see:"),
      list(
        "your profile: username, display name, bio and photo;",
        "your posts and replies;",
        "who you follow, and who follows you;",
        "how many likes and reposts each post has.",
      ),
      p(
        `Your email address is never shown. Stories are shown for ${count(c.story_lifetime_hours, "hour")}, only to the people who follow you, and anyone with an account can follow you. Only you see how many people viewed a story of yours; nobody sees who.`,
      ),
    ],
  },
  {
    id: "why",
    title: "Why, and on what legal basis",
    blocks: [
      list(
        [
          "To provide the service you signed up for (Art. 6(1)(b) GDPR, a contract with you): your account, profile, posts, likes, reposts, follows, stories, sessions and two-factor login; the emails that verify your address and reset your password; and the download of your data.",
        ],
        [
          "To keep accounts and the service safe (Art. 6(1)(f) GDPR, a legitimate interest in security): the rate-limit counters and email records; the security emails that tell you when two-factor login is turned on or off, a recovery code is used, wrong codes are entered several times, or someone tries to register with your address; the backups, to recover from a failure; and the error logs, to find and fix faults. None of this follows what you do on Hopsnop, and you can object to it (see Your rights).",
        ],
      ),
      p(
        "An account needs a username, an email address and a password; without them Hopsnop can't provide one. Everything else you add is up to you.",
      ),
    ],
  },
  {
    id: "recipients",
    title: "Who receives your data",
    blocks: [
      list(
        [
          "Resend, which sends Hopsnop's emails. It receives your email address and the text of each email, with any link in it. Resend processes this email on servers in its EU region. ",
          RESEND_TERMS,
        ],
        [HOSTING, ", which runs the server Hopsnop is on, in the EU. The database, the photos and the backups are on that server."],
        ...OFFSITE_RECIPIENTS,
      ),
      p("Nobody else. Hopsnop doesn't sell or share personal data, and other users see only what this notice says is public."),
    ],
  },
  {
    id: "retention",
    title: "How long it is kept",
    blocks: [
      {
        kind: "table",
        caption: "How long each kind of data is kept",
        head: ["Data", "Kept"],
        rows: [
          ["Your account and profile", "Until you delete your account. Deletion is immediate."],
          [
            "An account whose email address is never verified",
            `Deleted ${count(s.unverified_account_retention_days, "day")} after it was registered.`,
          ],
          [
            "Posts and replies",
            "Until you delete them, or your account. A deleted post that has replies stays as an empty placeholder, with no author and no text, so that the thread still reads.",
          ],
          ["Likes, reposts and follows", "Until you undo them, or delete your account."],
          [
            "Stories, and who viewed them",
            `Shown for ${count(c.story_lifetime_hours, "hour")}, then deleted ${count(s.expired_story_retention_hours, "hour")} later.`,
          ],
          [
            "Sessions",
            `A login lasts at most ${count(s.session_lifetime_days, "day")}. Its record is deleted ${count(s.ended_session_retention_days, "day")} after it expires or is ended, by logging out or otherwise.`,
          ],
          [
            "Email links",
            `A verification link works for ${count(s.email_verification_token_lifetime_hours, "hour")}, a reset link for ${count(s.password_reset_token_lifetime_minutes, "minute")}. Either is deleted ${count(s.spent_token_retention_days, "day")} after it is used or expires.`,
          ],
          [
            "Two-factor login",
            `Until you turn it off, or delete your account. A login challenge lasts ${count(s.login_challenge_lifetime_minutes, "minute")}, and a setup you don't finish ${count(c.pending_two_factor_hours, "hour")}; each is deleted once it has run out.`,
          ],
          [
            "Rate-limit counters",
            `Each counts for ${count(s.rate_limit_window_minutes, "minute")}, and is deleted ${count(s.rate_limit_retention_hours, "hour")} after that.`,
          ],
          ["Email records", `Deleted ${count(c.queued_email_hours, "hour")} after the email.`],
          [
            "Photos",
            `A photo you replace or remove is deleted at once. One left behind by an upload that failed is deleted after ${count(s.orphaned_image_retention_hours, "hour")}.`,
          ],
          [
            "Error logs",
            `No fixed period: each part of the service keeps at most ${d.log_files_kept} files of ${d.log_file_megabytes} MB, and the oldest is replaced when they are full.`,
          ],
          ["Backups", BACKUP_SENTENCE],
        ],
      },
      p(
        "The clean-up runs every hour, so “deleted after” means within the hour after that time.",
      ),
      p(
        `${BACKUP_SENTENCE} A backup of the database and the photos is taken every night and before each update of the service. Anything deleted, a deleted account included, stays in the backups until they are deleted. `,
        ...OFFSITE_SENTENCE,
      ),
    ],
  },
  {
    id: "cookies",
    title: "Cookies",
    blocks: [
      p(
        `Hopsnop sets one cookie, __Host-hopsnop_session, when you log in. It holds a random token that tells the server which session is yours; the server stores only a hash of it. The page's scripts can't read it (HttpOnly), it is sent only over HTTPS (Secure) and only to Hopsnop's API, and not with requests that other sites start (SameSite=Lax). It lasts until you log out, or at most ${count(s.session_lifetime_days, "day")}.`,
      ),
      p(
        "It is strictly necessary to keep you logged in, the service you asked for, so there is no consent banner. Hopsnop sets no other cookie and stores nothing else in your browser.",
      ),
    ],
  },
  {
    id: "rights",
    title: "Your rights",
    blocks: [
      list(
        "Access and portability (Art. 15 and 20 GDPR): Settings, Download your data, gives you a ZIP of everything Hopsnop holds that is yours, in JSON, with your photos. It asks for your password, and a code if two-factor login is on.",
        [
          "Rectification (Art. 16): change your display name, bio and photo in Edit profile. Your username and email address can't be changed in the app; write to ",
          CONTACT,
          " and they will be corrected.",
        ],
        "Erasure (Art. 17): delete a post at any time, or your whole account in Settings, Delete your account. Deletion is immediate and final: your profile, posts, replies, photos, stories, likes, reposts, follows and sessions go at once, your username becomes free, and replies that others wrote to your posts stay under an empty placeholder. Copies stay in the backups until they are deleted, as above.",
        ["Restriction (Art. 18) and objection (Art. 21): write to ", CONTACT, "."],
        [
          "Complaint: you can complain to the Polish supervisory authority, the President of the Personal Data Protection Office (UODO, ",
          { href: "https://uodo.gov.pl", text: "uodo.gov.pl" },
          "), or to the authority where you live or work.",
        ],
      ),
    ],
  },
  {
    id: "security",
    title: "Security",
    blocks: [
      p("The measures in place include:"),
      list(
        "passwords hashed with Argon2;",
        "optional two-factor login, with its secrets encrypted (AES-256-GCM);",
        "HTTPS for every connection, with HSTS;",
        "the password, and a code if two-factor login is on, asked again before your data is downloaded, your password changed or your account deleted;",
        "limits on login attempts, codes and emails;",
        "a Content Security Policy on every page, which blocks scripts that Hopsnop didn't send.",
      ),
      p("No system can promise that it will never be breached."),
    ],
  },
  {
    id: "age",
    title: "Age",
    blocks: [p(`Hopsnop is for people aged ${MINIMUM_AGE} or over. It doesn't check anyone's age.`)],
  },
  {
    id: "changes",
    title: "Changes to this notice",
    blocks: [
      p(
        "When what Hopsnop does with personal data changes, this notice changes with it, and the date below says when it last did.",
      ),
    ],
  },
];
