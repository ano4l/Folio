"use client";
import dynamic from "next/dynamic";
import { useParams } from "next/navigation";
import { Spinner } from "../ui";

const NoteView = dynamic(() => import("./NoteView"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full items-center justify-center">
      <Spinner />
    </div>
  ),
});

export default function NotePage() {
  const { noteId } = useParams<{ noteId: string }>();
  return <NoteView key={noteId} noteId={noteId} />;
}
