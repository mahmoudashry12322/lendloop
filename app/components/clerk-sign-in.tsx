"use client";

import dynamic from "next/dynamic";

const SignIn = dynamic(() => import("@clerk/nextjs").then((mod) => mod.SignIn), { ssr: false });

export function ClerkSignIn() {
  return (
    <div style={{ display: "flex", justifyContent: "center", padding: "64px 0" }}>
      <SignIn />
    </div>
  );
}
