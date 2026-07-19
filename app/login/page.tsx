import { AccessForm } from "@/components/access-form";
import { Suspense } from "react";

export default function LoginPage() {
  return (
    <Suspense>
      <AccessForm />
    </Suspense>
  );
}
