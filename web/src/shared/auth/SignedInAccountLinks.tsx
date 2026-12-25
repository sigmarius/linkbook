"use client";

import { TextLink } from "@/shared/ui";
import { LogoutButton } from "./LogoutButton";

/** Header actions for a signed-in user: profile and logout on this device. */
export function SignedInAccountLinks() {
  return (
    <>
      <TextLink href="/profile">Профиль</TextLink>
      <LogoutButton />
    </>
  );
}
