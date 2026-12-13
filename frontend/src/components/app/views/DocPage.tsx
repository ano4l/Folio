"use client";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { useApp } from "../state";
import Reader from "./Reader";

export default function DocPage() {
  const { docId } = useParams<{ docId: string }>();
  const { docTarget, remember, documents } = useApp();
  // A shared link can carry the page as ?p=12.
  const [linked, setLinked] = useState<{ page: number | null; nonce: number } | null>(null);
  useEffect(() => {
    const page = Number(new URLSearchParams(window.location.search).get("p"));
    if (page > 0) setLinked({ page, nonce: 1 });
  }, []);
  // Opening by link or reload still counts as "recently opened".
  const known = documents.some((doc) => doc.id === docId);
  useEffect(() => {
    if (known) remember("doc", docId);
  }, [docId, known, remember]);
  const target = docTarget?.id === docId ? docTarget : linked;
  return <Reader key={docId} docId={docId} target={target} />;
}
