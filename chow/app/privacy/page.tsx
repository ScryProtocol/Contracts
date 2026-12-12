import type { Metadata } from "next";
import { LegalPage, LegalSection } from "../components/legal";
import { withBase } from "../lib/base-path";
import { HK_PATH } from "../lib/home-kitchen";
import { KEPT, LEGAL_AGE, LEGAL_COMPANY, LEGAL_EMAIL, TERMS_PATH } from "../lib/legal";

// chow's privacy policy: what chow knows about someone, who else is shown it, which other companies are sent any of
// it, how long it is kept, and what they can do about it, on one page anyone can read without signing in. The landing
// page, the sign-up form and the household sheet link here. Every line is what the code does, and is to be changed
// with it: what an account holds (db/schema.ts), what a listing shows (publicGroup in app/lib/domain.ts), what goes
// to the recipe planner (groupNeeds in app/lib/recipe.ts), what a download holds and a deletion removes (app/api/auth),
// and the map's tiles and searches (app/lib/security-headers.ts, app/api/areas). The numbers are KEPT, in
// app/lib/legal.ts. Static: nothing here is read from the database or the request.

const TITLE = "Privacy policy · chow";
const ABOUT = "What chow knows about you, who else sees it, the companies that help run it, how long things are kept, and how to download or delete your data.";
export const metadata: Metadata = { title: TITLE, description: ABOUT, openGraph: { title: TITLE, description: ABOUT, siteName: "chow", type: "website" } };

const mail = `mailto:${LEGAL_EMAIL}`;
const chat = KEPT.chatMessages.toLocaleString("en-US");

export default function Privacy() {
  return (
    <LegalPage title="Privacy policy" other={{ href: TERMS_PATH, label: "Terms of service" }}
      lead={`What chow knows about you, who else sees it, and what you can do about it. chow is run by ${LEGAL_COMPANY} (“we”), which is responsible for your information.`}>

      <LegalSection id="short" title="the short version">
        <ul>
          <li>chow keeps what it needs to run dinner groups. It has no adverts, no trackers and no analytics.</li>
          <li>We don’t sell your information, and we don’t use it to train AI.</li>
          <li>Exact addresses, menus and chat are only for the accepted members of a group.</li>
          <li>You can download everything chow holds about you, or delete your account, from Your household, at any time.</li>
        </ul>
      </LegalSection>

      <LegalSection id="collect" title="1. what chow keeps">
        <p><b>Your account.</b> Your email address and your password. The password is kept for us by Firebase Authentication, a Google service, and is never stored anywhere in a form that can be read.</p>
        <p><b>Your household.</b> Its name, colour and mascot, the name of each diner (one or two), each diner’s food notes, and a “how to pay me” note if you add one. Food notes are optional, and what goes in them is up to you. They can say something about a person’s health or beliefs, so write only what your groups need to cook for you.</p>
        <p><b>Your groups.</b> The groups you start, join or ask to join, and what happens in them: the group’s name, description and settings, cook locations (a name, an address and a spot on the map), dinners (menu, ingredients, allergens, notes, recipes), bookings and usual weeks, requests to join with their message, chat, the record of who owes whom and what was marked paid, and the scores households give dinners. For a paid group in California, also the permit details its hosts post.</p>
        <p><b>Recipes.</b>{` The recipes you save in your recipe book, with the star, chapter and note you put on each, and the names of the last ${KEPT.aiPlanNames} recipes planned with AI for you or for a group, so it doesn’t keep suggesting the same dinner. chow does not keep the brief you type.`}</p>
        <p><b>Subscriptions.</b> If you set off to pay for chow+ or chow host: your customer number at Stripe, which subscription it is, how it stands and when it is paid to. Never a card number. Stripe keeps those.</p>
        <p><b>Reports.</b> If you report something: what it was, the reason, any words you add, and a copy of what you reported as it stood then.</p>
        <p><b>Notifications.</b> For each device you turn them on for, the address and keys your browser gives chow to send them to.</p>
        <p><b>Signing in and keeping chow safe.</b>{` One cookie that keeps you signed in. Your internet address (IP), which chow uses to limit sign-in attempts and keeps only in scrambled form, for ${KEPT.signInMinutes} minutes. Our web server’s own log of requests (IP address, time, page, browser), which is kept for a limited time. When something fails, a note of what failed, not what you wrote.`}</p>
        <p><b>Kept on your device, and never sent to chow.</b> Where you last had the map, which includes your own position if you let the map use it; your light or dark choice; the group and tab you had open; what you’ve asked your recipe book to leave out, such as an allergen; and any practice groups you try.</p>
      </LegalSection>

      <LegalSection id="sees" title="2. who sees what">
        <p><b>Anyone, signed in or not.</b> For a group its hosts chose to put on the map: its name and description, a soft patch on the map covering its rough area (never an address), who it is for, its nights, food style and price, and how many households and places it has. For a paid group in California, the permit its hosts posted. A group that is off the map shows these only to someone holding its invite link.</p>
        <p><b>The hosts of a group you ask to join.</b> Your household’s name, your diners’ names and food notes, and the message you send.</p>
        <p><b>The members of your groups.</b> Your household’s name, colour and mascot, your diners’ names and food notes, your “how to pay me” note, what you cook and book, what you say in the chat, and the group’s money record. Members see each cook location’s address.</p>
        <p><b>Nobody else in chow.</b> Your email address is never shown to other members. A score you give a dinner is never shown as yours: the group sees how many households scored it and, once two have, the average.</p>
        <p><b>Reports.</b> A report goes to the people who run chow. Nobody in the group is told that one was made, or by whom.</p>
        <p><b>Your calendar link.</b> The link that feeds your dinners to a calendar app works without signing in, and shows when and where you are eating. Keep it to yourself. Changing your password replaces it.</p>
        <p><b>The people who run chow</b> can read what is stored when they need to, to keep chow working, answer you, or act on a report.</p>
      </LegalSection>

      <LegalSection id="others" title="3. the companies that help run chow">
        <p>chow sends each of these only what its job needs:</p>
        <ul>
          <li><b>Google (Firebase Authentication)</b>, to sign you in: your email address and password.</li>
          <li><b>Resend</b>, to send email about your groups: your email address and what the email says, which can include names and chat messages from your groups.</li>
          <li><b>Stripe</b>, to take payment for chow+ and chow host: your email address and your chow account number from us, and whatever you give Stripe yourself on its pages.</li>
          <li><b>Anthropic</b>, to plan a recipe with AI: the brief you type, portions and time, and for a group’s dinner its food style, its members’ food notes with names taken out, and the names of recent dishes. Never your name, email or address. Under Anthropic’s terms for businesses, it does not train its models on what chow sends.</li>
          <li><b>OpenStreetMap</b>, for the map: your browser fetches the map’s pictures straight from OpenStreetMap, so it sees your IP address and which part of the map you are looking at. A search for a place goes through chow, so OpenStreetMap sees the words but not who typed them.</li>
          <li><b>Your browser’s notification service</b> (Apple, Google, Mozilla or Microsoft), to deliver notifications to a device: each one is encrypted so that only your device can read it.</li>
          <li><b>Our hosting provider</b>, for the server chow and its database run on.</li>
        </ul>
        <p>Beyond those, we pass information on only when the law requires it (a court order, or what California has chow tell health agencies about <a href={withBase(HK_PATH)}>home kitchens</a>), when it is needed to protect someone from harm, or to a company that takes over chow, which would be held to this policy. We would tell you first.</p>
        <p><b>We don’t sell your information, we don’t share it for advertising, and we don’t use it to train AI.</b></p>
      </LegalSection>

      <LegalSection id="cookies" title="4. cookies">
        <p>{`chow sets one cookie. It keeps you signed in for up to ${KEPT.sessionDays} days, can’t be read by scripts, and goes when you sign out. chow can’t work without it, so there is no banner asking about it. There are no advertising or analytics cookies.`}</p>
        <p>Stripe’s pages set Stripe’s own cookies when you go there to pay.</p>
      </LegalSection>

      <LegalSection id="kept" title="5. how long things are kept">
        <p><b>While you have an account,</b> chow keeps what is listed above.</p>
        <p><b>When you delete your account,</b> these go at once: the account and its sign-ins on every device, your household, your saved recipes, the scores you gave, the names of recipes planned with AI for you, anything waiting to be emailed to you, your devices’ notification details, and your customer record at Stripe. The sign-in Google keeps for us goes too if chow made it. If you already had one from another Betterrr app, it stays, and chow tells you so.</p>
        <p><b>What stays is the group’s own history.</b> The dinners you cooked or booked, the money record and the messages you sent remain for that group’s members. Messages keep the household name they were sent under. Everywhere else you are shown as “a former member”.</p>
        <p>{`A report you made stays until it is dealt with, without your name or the words you added, and goes ${KEPT.reportDays} days after that. A group’s chat keeps its latest ${chat} messages. A closed group is kept as a record for the people who were in it.`}</p>
        <p>{`Backups are taken nightly and kept for ${KEPT.backupNights} nights, so something you delete is gone from the last backup within ${KEPT.backupNights} days.`}</p>
      </LegalSection>

      <LegalSection id="choices" title="6. your choices">
        <ul>
          <li><b>See it and change it.</b> Your household, in chow, shows and edits what your groups see of you, and changes your email address or password.</li>
          <li><b>Download it.</b> “Download your data” there gives you one file with everything chow holds about you: account, household, groups, requests, recipes, messages, scores, reports, devices and subscription.</li>
          <li><b>Delete it.</b> “Delete account” there removes your account, as section 5 describes.</li>
          <li><b>Stop the emails.</b> Every email about a group carries a link that stops them. Emails you ask for yourself, such as a password reset, are still sent.</li>
          <li><b>Notifications and location.</b> Each device turns notifications on or off for itself, and your browser asks before the map can use your position.</li>
          <li><b>Off the map.</b> A group’s hosts can take it off the map whenever they like.</li>
        </ul>
        <p>For anything else, including something you can’t reach yourself, <a href={mail}>email us</a>. We answer within 30 days.</p>
      </LegalSection>

      <LegalSection id="europe" title="7. if you live in the UK or Europe">
        <p>{`${LEGAL_COMPANY} is the controller of your information. We use it on these grounds: to provide chow as our `}<a href={withBase(TERMS_PATH)}>terms</a> promise (your account, your groups, a subscription); our legitimate interest in keeping chow safe and working (sign-in limits, logs, backups, reports and moderation); your consent, which you can take back at any time, for food notes, notifications and your position on the map; and the law, where it requires us to keep or pass something on.</p>
        <p>You have the right to see your information, have it corrected or deleted, have a copy to take elsewhere, and to object to or restrict what we do with it. Section 6 says how. You can also complain to your data protection authority, which in the UK is the Information Commissioner’s Office.</p>
        <p>Betterrr and most of the companies in section 3 are in the United States, so your information is handled there, under this policy and the data protection terms those companies give the businesses that use them.</p>
      </LegalSection>

      <LegalSection id="california" title="8. if you live in California">
        <p>We don’t sell your personal information or share it for advertising, and we use sensitive information, such as food notes, only to run chow. You can ask to know what we hold, to correct it and to delete it, as section 6 describes, and we won’t treat you differently for asking.</p>
      </LegalSection>

      <LegalSection id="children" title="9. children">
        <p>{`chow is for adults. An account needs someone ${LEGAL_AGE} or older, and we don’t knowingly keep information about children. If you think a child has made an account, `}<a href={mail}>tell us</a> and we will remove it.</p>
      </LegalSection>

      <LegalSection id="safe" title="10. keeping it safe">
        <p>chow is only reached over an encrypted connection. Passwords are never stored in a form that can be read, sign-in attempts are limited, card details never reach us, and addresses are shown to accepted members only. No service can promise perfect security. If something goes wrong that affects your information, we will tell you, as the law requires.</p>
      </LegalSection>

      <LegalSection id="changes" title="11. changes, and how to reach us">
        <p>When this policy changes, the date at the top changes with it. If a change matters, we will tell you by email or in chow before it applies.</p>
        <p>{`Questions, and requests about your information: ${LEGAL_COMPANY}, at `}<a href={mail}>{LEGAL_EMAIL}</a>.</p>
      </LegalSection>
    </LegalPage>
  );
}
