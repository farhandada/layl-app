"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { Camera, Loader2, Trash2 } from "lucide-react";
import BottomSheet, { SheetRow } from "@/components/bottom-sheet";
import ReciterPhotoCropper from "@/components/reciter-photo-cropper";
import { ReciterCover } from "@/components/reciter-band";
import { useToast } from "@/components/toast-provider";

/**
 * The owner's control for a reciter's photo, in two places on the page: a
 * camera in the top row, always there, and the photo itself (`cover`), which
 * is what a thumb tries first (the owner, Nov 30 2026: "make as intuitive as
 * possible"). Both open the same sheet; with no photo, the camera goes
 * straight to picking one.
 */
export default function ReciterPhotoUpload({
  reciterId,
  name,
  photoUrl,
  cover = false,
}: {
  reciterId: string;
  name: string;
  photoUrl: string | null;
  /** Drawn as the page's photo (ReciterCover), or over the initials where
   * there is none, instead of the camera. */
  cover?: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [removing, setRemoving] = useState(false);
  // The page's refresh after a save or a removal: until it lands, the old
  // photo is still drawn, so the camera keeps spinning through it.
  const [refreshing, startRefresh] = useTransition();
  const busy = removing || refreshing;
  const [pickedFile, setPickedFile] = useState<File | null>(null);
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  // Replace and Remove behind a tap, rather than a "Remove photo" link on a
  // page meant for listening (design review, Nov 2026).
  const [choosing, setChoosing] = useState(false);

  /** The upload, awaited by the cropper: an error to show there, or null. */
  async function upload(blob: Blob): Promise<string | null> {
    const form = new FormData();
    form.set("file", new File([blob], "cropped.jpg", { type: "image/jpeg" }));

    const res = await fetch(`/api/reciters/${reciterId}/photo`, {
      method: "POST",
      body: form,
    }).catch(() => null);

    if (!res) return "No connection. Try again.";
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      return data?.error ?? "Couldn’t save the photo.";
    }
    setPickedFile(null);
    startRefresh(() => router.refresh());
    return null;
  }

  async function remove() {
    setConfirmingRemove(false);
    setRemoving(true);
    const res = await fetch(`/api/reciters/${reciterId}/photo`, {
      method: "DELETE",
    }).catch(() => null);
    setRemoving(false);
    if (res?.ok) startRefresh(() => router.refresh());
    else toast("Couldn’t remove the photo", { failed: true });
  }

  const open = () => (photoUrl ? setChoosing(true) : inputRef.current?.click());

  return (
    <>
      {cover && photoUrl ? (
        <button
          type="button"
          onClick={open}
          disabled={busy}
          aria-label="Edit photo"
          className="relative mx-auto mb-5 mt-1 block rounded-[14px] transition active:scale-[0.98]"
        >
          <ReciterCover name={name} photoUrl={photoUrl} className="" />
          {busy && (
            <span className="absolute inset-0 flex items-center justify-center rounded-[14px] bg-black/40">
              <Loader2 size={26} className="animate-spin text-white" />
            </span>
          )}
        </button>
      ) : cover ? (
        // No photo: the faint initials the band draws are where a photo
        // goes, so a tap there picks one, as the camera does. Unseen, so
        // the page looks as a listener's does; it only lights on press.
        <button
          type="button"
          onClick={open}
          disabled={busy}
          aria-label="Add a photo"
          data-initials-photo
          className="absolute left-1/2 top-0 flex h-24 w-64 -translate-x-1/2 items-center justify-center rounded-2xl transition active:bg-white/[0.06]"
        >
          {busy && <Loader2 size={24} className="animate-spin text-text/70" />}
        </button>
      ) : (
        <button
          type="button"
          onClick={open}
          disabled={busy}
          aria-label={photoUrl ? "Replace photo" : "Add a photo"}
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-text disabled:opacity-60"
        >
          {busy ? <Loader2 size={20} className="animate-spin" /> : <Camera size={20} />}
        </button>
      )}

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

      {pickedFile && (
        <ReciterPhotoCropper file={pickedFile} onCancel={() => setPickedFile(null)} onConfirm={upload} />
      )}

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

      {/* Asked first: the photo was picked and cropped by hand, and the
          delete takes the file with it. */}
      {confirmingRemove && (
        <BottomSheet title={`Remove ${name}’s photo?`} onClose={() => setConfirmingRemove(false)}>
          <SheetRow icon={<Trash2 size={18} />} label="Remove photo" danger onClick={remove} />
          <SheetRow label="Cancel" onClick={() => setConfirmingRemove(false)} />
        </BottomSheet>
      )}
    </>
  );
}
