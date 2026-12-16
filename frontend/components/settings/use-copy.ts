"use client";

import { useState } from "react";

/** For secrets, so nothing is logged and the status never repeats the text. */
export function useCopy(text: string) {
  const [status, setStatus] = useState("");

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setStatus("Copied.");
    } catch {
      setStatus("Couldn't copy. Select the text and copy it yourself.");
    }
  }

  return { copy, status };
}
