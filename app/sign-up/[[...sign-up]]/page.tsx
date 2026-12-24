import { SignUp } from "@clerk/nextjs";
import type { Metadata } from "next";
import { Suspense } from "react";
import { FormLoading, WayIn } from "@/components/site/way-in";

export const metadata: Metadata = { title: "Create an account" };

export default function SignUpPage() {
  return (
    <WayIn>
      <FormLoading what="sign-up" />
      <Suspense>
        <SignUp />
      </Suspense>
    </WayIn>
  );
}
