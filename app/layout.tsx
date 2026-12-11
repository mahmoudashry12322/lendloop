import type { Metadata } from "next";
import { clerkEnabled } from "@/lib/session";
import "./globals.css";

export const metadata: Metadata = {
  title: "LendLoop — borrow what you need, lend what you don't",
  description: "A neighbourhood tool-lending board with automated request notifications and overdue reminders.",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  if (!clerkEnabled) {
    return (
      <html lang="en">
        <body>{children}</body>
      </html>
    );
  }
  const { ClerkProvider } = await import("@clerk/nextjs");
  return (
    <html lang="en">
      <body>
        <ClerkProvider
          signInUrl="/sign-in"
          signUpUrl="/sign-up"
          signInFallbackRedirectUrl="/app"
          signUpFallbackRedirectUrl="/app"
          afterSignOutUrl="/"
        >
          {children}
        </ClerkProvider>
      </body>
    </html>
  );
}
