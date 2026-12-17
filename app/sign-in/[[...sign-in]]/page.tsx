import { SignIn } from "@clerk/nextjs";
import { Suspense } from "react";
import { FormLoading, WayIn } from "@/components/way-in";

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
