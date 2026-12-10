import type { ReactNode } from "react";
import { withBase } from "../lib/base-path";
import { CDPH, HK_DISCLOSURE, HK_LIMITS, HK_LIMITS_LONG, HK_PATH, HK_REPORT_REASON, HK_STATEMENT, isCaHomeKitchen, permitLine, postedKitchen } from "../lib/home-kitchen";
import type { PostedKitchen } from "../lib/types";
import { Icon, type IconName } from "./icons";

// What California asks a site to say beside a home kitchen it lists (see app/lib/home-kitchen.ts), as three more rows
// of a group's own info card: on its People tab, its sheet in Find and its public page (app/g/[id]). Only for a paid
// group with a cook location in California; for every other group this draws nothing, so nothing about it changes.
// No hooks and nothing of the browser's, so the server-rendered page uses it as the screens do.

type Props = {
  /** The group, whole or as a listing (see isCaHomeKitchen), with whatever its hosts posted of their permit. */
  group: Parameters<typeof isCaHomeKitchen>[0] & { homeKitchen?: PostedKitchen };
  /** Drawn as the People tab's rules are, each icon on a soft dot; else as a listing's facts. */
  rules?: boolean;
  /** A host is looking: with no permit posted, say where one is added. */
  host?: boolean;
};

const out = { target: "_blank", rel: "noreferrer" } as const;

/** The rows themselves, to sit at the end of the list they join; nothing at all for a group that isn't a California home kitchen. */
export function HomeKitchenFacts({ group, rules = false, host = false }: Props) {
  if (!isCaHomeKitchen(group)) return null;
  const kitchen = postedKitchen(group.homeKitchen);
  const permit = permitLine(kitchen);
  const posted = [kitchen.business, permit, kitchen.address].filter(Boolean).join(" · ");
  const row = (icon: IconName, children: ReactNode) => (rules
    ? <li><span className="rule-dot" aria-hidden="true"><Icon name={icon} size={15} stroke={2.3} /></span><span>{children}</span></li>
    : <li><Icon name={icon} size={16} stroke={2.3} /><span>{children}</span></li>);
  return (
    <>
      {row("home", <>
        <b>{HK_STATEMENT}.</b>{" "}
        {posted && `${posted}. `}
        {!permit && (host ? "No permit number posted yet: add it in group settings. " : "The hosts haven’t posted a permit number yet. ")}
        {`${HK_LIMITS.year} permit limits: ${HK_LIMITS_LONG}. `}
        <a href={CDPH.homeKitchens} {...out}>California’s rules (CDPH)</a>
      </>)}
      {row("coin", <><b>Fees &amp; insurance.</b> {HK_DISCLOSURE}</>)}
      {row("flag", <>
        <b>Food safety.</b> {`Tell chow with “Report this group”, choosing “${HK_REPORT_REASON}”, or tell the `}
        <a href={CDPH.complaint} {...out}>California Department of Public Health</a>{". "}
        <a href={withBase(HK_PATH)} {...out}>Home kitchens on chow</a>
      </>)}
    </>
  );
}

export default HomeKitchenFacts;
