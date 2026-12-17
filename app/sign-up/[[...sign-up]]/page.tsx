import { SignUp } from "@clerk/nextjs";
import { Suspense } from "react";
import { FormLoading, WayIn } from "@/components/way-in";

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
