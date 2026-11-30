"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Camera, Loader2, Trash2 } from "lucide-react";
import BottomSheet, { SheetRow } from "@/components/bottom-sheet";
import ReciterPhotoCropper from "@/components/reciter-photo-cropper";

/**
 * The owner's control for a reciter's photo: a camera button on the page's
 * band (components/reciter-band.tsx). Until Nov 30 2026 it was the round
 * avatar itself, which the band header no longer draws.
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
      <div className="relative">
        {/* A camera at the top of the band: the photo is the page's
            backdrop now, not a round picture that could be its own button. */}
        <button
          onClick={() => (photoUrl ? setChoosing(true) : inputRef.current?.click())}
          disabled={busy}
          aria-label={photoUrl ? "Replace photo" : "Add a photo"}
          className="flex h-12 w-12 items-center justify-center rounded-full text-text disabled:opacity-60"
        >
          {busy ? <Loader2 size={20} className="animate-spin" /> : <Camera size={20} />}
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
        <p role="status" className="absolute right-0 top-12 w-40 text-right text-xs text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}
