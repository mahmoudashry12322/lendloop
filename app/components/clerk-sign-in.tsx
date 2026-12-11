"use client";

import dynamic from "next/dynamic";

const SignIn = dynamic(() => import("@clerk/nextjs").then((mod) => mod.SignIn), { ssr: false });
const SignUp = dynamic(() => import("@clerk/nextjs").then((mod) => mod.SignUp), { ssr: false });

// Routes and redirects are set once on <ClerkProvider> in app/layout.tsx.
export function ClerkSignIn() {
  return (
    <div style={{ display: "flex", justifyContent: "center", padding: "64px 0" }}>
      <SignIn />
    </div>
  );
}

export function ClerkSignUp() {
  return (
    <div style={{ display: "flex", justifyContent: "center", padding: "64px 0" }}>
      <SignUp />
    </div>
  );
}
