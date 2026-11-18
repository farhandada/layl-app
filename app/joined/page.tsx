import Joined from "./joined";

/**
 * Where an invite link lands once its cookie is set (app/join/[code]). Blank
 * on purpose: it is on screen for as long as it takes to drop the last
 * person's cached pages and queue, then replaces itself with Home.
 */
export default function JoinedPage() {
  return <Joined />;
}
