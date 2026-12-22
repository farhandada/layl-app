"use client";

import { useState } from "react";
import Switch from "@/components/switch";
import { useToast } from "@/components/toast-provider";

/**
 * Settings → "Show my profile": whether friends may open your profile
 * (lib/friends.ts). Off, they see your picture and name and nothing of your
 * listening. The second line is the list of what is shown, as Skip breaks'
 * says what a break is: the switch means nothing without it.
 */
export default function ShowProfileRow({
  initial,
  className,
  icon,
}: {
  initial: boolean;
  className: string;
  icon?: React.ReactNode;
}) {
  const [on, setOn] = useState(initial);
  const toast = useToast();

  function change(next: boolean) {
    setOn(next);
    fetch("/api/friends/profile", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ show: next }),
    })
      .then((res) => {
        if (!res.ok) throw new Error();
      })
      .catch(() => {
        setOn(!next);
        toast("Couldn't save", { failed: true });
      });
  }

  return (
    <div className={className}>
      {icon}
      <span className="min-w-0 flex-1 py-1">
        <span className="block text-base">Show my profile</span>
        <span className="block text-[13px] leading-snug text-muted">Streak, most listened reciters, On repeat</span>
      </span>
      <Switch on={on} label="Show my profile" onChange={change} />
    </div>
  );
}
