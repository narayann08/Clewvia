import { SignIn } from "@clerk/nextjs";
import type { Metadata } from "next";
import { Suspense } from "react";
import { FormLoading, WayIn } from "@/components/site/way-in";

export const metadata: Metadata = { title: "Sign in" };

export default function SignInPage() {
  return (
    <WayIn>
      <FormLoading what="sign-in" />
      <Suspense>
        <SignIn />
      </Suspense>
    </WayIn>
  );
}
