"use client";

import { Alert, AlertDescription, AlertIcon, AlertTitle } from "@appica/ui-react/alert";
import { Button } from "@appica/ui-react/button";
import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from "@appica/ui-react/card";
import { Field, FieldDescription, FieldLabel } from "@appica/ui-react/field";
import { Input } from "@appica/ui-react/input";
import { Spinner } from "@appica/ui-react/spinner";
import { AlertTriangle, ArrowRight } from "@appica/icons-react";
import { FormEvent, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";

function safeNext(value: string | null) {
  return value && value.startsWith("/") && !value.startsWith("//") && !value.includes("\\") ? value : "/";
}

export function AccessForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Tidak dapat masuk.");
      router.replace(safeNext(params.get("next")));
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Tidak dapat masuk.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="grid min-h-dvh place-items-center px-4 py-6 sm:px-6">
      <Card frame="solid" className="w-full max-w-md" render={<form onSubmit={submit} noValidate />}>
        <CardHeader className="gap-6">
          <Link href="/login" className="text-sm font-semibold tracking-tight text-foreground-intense" aria-label="Al Hayaa Studio">
            Al Hayaa <span className="text-primary">Studio</span>
          </Link>
          <div className="grid gap-2">
            <CardTitle render={<h1 />} className="text-3xl tracking-tight sm:text-4xl">Masuk ke studio</CardTitle>
            <CardDescription>Gunakan kode akses pribadi untuk melanjutkan ke workspace upscale.</CardDescription>
          </div>
        </CardHeader>

        <div className="grid gap-5 px-6 pb-6 group-data-inset/card:px-4">
          <Field>
            <FieldLabel htmlFor="access-code">Kode akses</FieldLabel>
            <Input
              id="access-code"
              type="password"
              inputSize="lg"
              autoComplete="current-password"
              value={code}
              disabled={loading}
              onChange={(event) => setCode(event.target.value)}
              aria-describedby="access-code-help"
              required
            />
            <FieldDescription id="access-code-help">Sesi perangkat ini berlaku selama 30 hari.</FieldDescription>
          </Field>

          {error ? (
            <Alert variant="error" layout="inline">
              <AlertIcon><AlertTriangle /></AlertIcon>
              <AlertTitle as="div">Tidak dapat masuk</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}
        </div>

        <CardFooter className="flex-col items-stretch sm:flex-col">
          <Button type="submit" size="lg" className="w-full" disabled={loading || code.length === 0} focusableWhenDisabled>
            {loading ? <Spinner variant="dots" currentColor data-icon="start" aria-label="Memeriksa kode" /> : <ArrowRight data-icon="start" />}
            {loading ? "Memeriksa kode" : "Masuk ke studio"}
          </Button>
          <p className="text-center text-xs text-foreground-muted">Workspace privat Al Hayaa Studio</p>
        </CardFooter>
      </Card>
    </main>
  );
}
