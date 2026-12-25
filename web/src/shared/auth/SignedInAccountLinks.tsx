"use client";

import Link from "next/link";
import { LogoutButton } from "./LogoutButton";

/** Header actions for a signed-in user: profile and logout on this device. */
export function SignedInAccountLinks() {
  return (
    <>
      <Link
        href="/profile"
        className="text-sm font-medium text-foreground underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
      >
        Профиль
      </Link>
      <LogoutButton />
    </>
  );
}
