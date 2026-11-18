"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Camera, Loader2, Trash2 } from "lucide-react";
import BottomSheet, { SheetRow } from "@/components/bottom-sheet";
import ReciterAvatar from "@/components/reciter-avatar";
import ReciterPhotoCropper from "@/components/reciter-photo-cropper";

/**
 * The reciter's avatar, doubling as its own upload control.
 *
 * With no photo this renders exactly the same generated initials avatar used
 * everywhere else, so the page looks no different until one is added.
 */
export default function ReciterPhotoUpload({
  reciterId,
  name,
  photoUrl,
}: {
  reciterId: string;
  name: string;
  photoUrl: string | null;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pickedFile, setPickedFile] = useState<File | null>(null);
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  // Replace and Remove behind a tap on the photo, rather than a "Remove
  // photo" link under it on a page meant for listening (design review,
  // Nov 2026). With no photo there's nothing to choose between, so a tap
  // still goes straight to picking one.
  const [choosing, setChoosing] = useState(false);

  async function upload(file: File) {
    setBusy(true);
    setError(null);

    const form = new FormData();
    form.set("file", file);

    const res = await fetch(`/api/reciters/${reciterId}/photo`, {
      method: "POST",
      body: form,
    }).catch(() => null);

    setBusy(false);

    if (!res?.ok) {
      const data = await res?.json().catch(() => ({}));
      setError(data?.error ?? "Upload failed.");
      return;
    }
    router.refresh();
  }

  async function remove() {
    setConfirmingRemove(false);
    setBusy(true);
    setError(null);

    const res = await fetch(`/api/reciters/${reciterId}/photo`, {
      method: "DELETE",
    }).catch(() => null);

    setBusy(false);
    if (res?.ok) router.refresh();
    else setError("Could not remove the photo.");
  }

  return (
    <div className="shrink-0">
      <div className="group relative">
        <ReciterAvatar
          name={name}
          src={photoUrl}
          className="h-36 w-36 rounded-full shadow-2xl sm:h-44 sm:w-44"
        />

        <button
          onClick={() => (photoUrl ? setChoosing(true) : inputRef.current?.click())}
          disabled={busy}
          aria-label={photoUrl ? "Replace photo" : "Add a photo"}
          className="absolute inset-0 flex items-center justify-center rounded-full bg-black/60 opacity-0 transition group-hover:opacity-100 focus-visible:opacity-100 disabled:cursor-not-allowed"
        >
          {busy ? (
            <Loader2 size={22} className="animate-spin text-white" />
          ) : (
            <span className="flex flex-col items-center gap-1 text-white">
              <Camera size={22} />
              <span className="text-xs">{photoUrl ? "Replace" : "Add photo"}</span>
            </span>
          )}
        </button>

        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const picked = e.target.files?.[0];
            if (picked) setPickedFile(picked);
            // Clear it so picking the same file again still fires onChange.
            e.target.value = "";
          }}
        />
      </div>

      {pickedFile && (
        <ReciterPhotoCropper
          file={pickedFile}
          onCancel={() => setPickedFile(null)}
          onConfirm={(blob) => {
            setPickedFile(null);
            upload(new File([blob], "cropped.jpg", { type: "image/jpeg" }));
          }}
        />
      )}

      {/* Asked first: the photo was picked and cropped by hand, the delete
          takes the file with it, and this sits right under the avatar a thumb
          taps to replace it. 48px tall, where it was a 16px line of text. */}
      {choosing && (
        <BottomSheet title={`${name}’s photo`} onClose={() => setChoosing(false)}>
          <SheetRow
            icon={<Camera size={18} />}
            label="Replace photo"
            onClick={() => {
              setChoosing(false);
              inputRef.current?.click();
            }}
          />
          <SheetRow
            icon={<Trash2 size={18} />}
            label="Remove photo"
            danger
            onClick={() => {
              setChoosing(false);
              setConfirmingRemove(true);
            }}
          />
        </BottomSheet>
      )}

      {confirmingRemove && (
        <BottomSheet
          title={`Remove ${name}’s photo?`}
          onClose={() => setConfirmingRemove(false)}
        >
          <SheetRow
            icon={<Trash2 size={18} />}
            label="Remove photo"
            
            danger
            onClick={remove}
          />
          <SheetRow label="Cancel" onClick={() => setConfirmingRemove(false)} />
        </BottomSheet>
      )}

      {error && (
        <p role="status" className="mt-2 text-center text-xs text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}
