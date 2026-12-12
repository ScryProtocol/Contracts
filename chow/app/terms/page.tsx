import type { Metadata } from "next";
import { LegalPage, LegalSection } from "../components/legal";
import { withBase } from "../lib/base-path";
import { HK_PATH } from "../lib/home-kitchen";
import { LEGAL_AGE, LEGAL_COMPANY, LEGAL_EMAIL, LEGAL_FLOOR_USD, LEGAL_NOTICE_DAYS, LEGAL_STATE, PRIVACY_PATH } from "../lib/legal";

// chow's terms of service: the agreement between whoever uses chow and the company that runs it, on one page anyone
// can read without signing in. The landing page, the sign-up form (which says that making an account agrees to
// them) and the household sheet link here. What it says of the product is what the product does: chow lists groups
// and keeps their week, members cook for each other and settle money between themselves, and chow's own two
// subscriptions are paid on Stripe's pages (README, "chow+ and chow host"). Who stands behind it, and the numbers,
// are in app/lib/legal.ts. Static: nothing here is read from the database or the request.

const TITLE = "Terms of service · chow";
const ABOUT = "The agreement between you and the company that runs chow: who cooks, who pays whom, chow’s own subscriptions, and what chow is and isn’t responsible for.";
export const metadata: Metadata = { title: TITLE, description: ABOUT, openGraph: { title: TITLE, description: ABOUT, siteName: "chow", type: "website" } };

const mail = `mailto:${LEGAL_EMAIL}`;

export default function Terms() {
  return (
    <LegalPage title="Terms of service" other={{ href: PRIVACY_PATH, label: "Privacy policy" }}
      lead={`These terms are the agreement between you and ${LEGAL_COMPANY} (“Betterrr”, “we”), the company that runs chow. By making an account or using chow you agree to them. If you don’t agree, please don’t use chow.`}>

      <LegalSection id="short" title="the short version">
        <ul>
          <li>chow helps neighbours organise dinners together. It doesn’t cook, sell, deliver or inspect any food.</li>
          <li>Cooks answer for what they cook. Diners decide for themselves what is safe for them to eat.</li>
          <li>Money between members is theirs to settle. chow never holds it or moves it.</li>
          <li>chow+ and chow host are optional and renew every month until you cancel.</li>
        </ul>
        <p>This summary is here to help. The sections below are what count.</p>
      </LegalSection>

      <LegalSection id="you" title="1. you and your account">
        <p>{`You need to be ${LEGAL_AGE} or older, and able to agree to a contract, to have an account.`}</p>
        <p>An account is for one household: you, or you and one other person who eats with you. If you add a second diner, you confirm they are happy for their name and food notes to be shared with your groups, and you answer for them at dinners as you do for yourself.</p>
        <p>Keep your email address current and your password to yourself. What is done through your account counts as done by you, so tell us straight away if you think someone else has got in.</p>
      </LegalSection>

      <LegalSection id="chow" title="2. what chow is, and isn’t">
        <p>chow is a tool: a map of dinner groups, a shared week, bookings, a chat, and a record of who owes whom. The dinners themselves are arranged between the people in a group.</p>
        <p><b>Betterrr is not a party to those arrangements.</b> It is not a restaurant, a caterer, a food business, a delivery service, a payment service, or the employer or agent of any cook, host or member.</p>
        <p>We don’t interview or background-check anyone, visit or inspect kitchens, or check identities, permits, ingredients, allergens or anything else members tell each other. A permit shown on a California group is what its hosts posted. Groups marked as examples are for practice and are not real.</p>
      </LegalSection>

      <LegalSection id="food" title="3. cooking and eating">
        <p><b>If you cook,</b> the food is yours to answer for: preparing and keeping it safely, saying truthfully and fully what is in it, allergens included, and following the laws that apply to you, such as food safety rules, permits or registration, tax and insurance. Many places regulate food that is cooked at home for others, more so when money changes hands. Checking what applies where you live, before you cook, is up to you. In California, read <a href={withBase(HK_PATH)}>home kitchens on chow</a>.</p>
        <p><b>If you eat,</b> read the menu, the ingredients and the allergens first. They are what the cook wrote, and chow does not check them. A home kitchen handles many foods, and something that isn’t listed may still have touched your dinner. If an allergy or a food need matters to you, talk to the cook before you eat, and decide for yourself.</p>
        <p><b>Meeting people.</b> chow brings you to other people’s homes, and other people to yours. Use the judgement you would with anyone you have just met. You look after your own safety, your guests, your home and your belongings. In an emergency, call your local emergency number.</p>
      </LegalSection>

      <LegalSection id="groups" title="4. groups and hosts">
        <p>A group’s owner and hosts decide who joins, can remove a household, and can write off what a household owed. Those decisions are theirs, not chow’s. If you host, treat people fairly and never turn anyone away for a reason the law forbids.</p>
        <p>Putting a group on the map shows its name, description, rough area and a few facts about it to anyone. Exact addresses, menus and the chat are for accepted members only. The <a href={withBase(PRIVACY_PATH)}>privacy policy</a> says who sees what.</p>
        <p>What you learn inside a group (addresses, food notes, how someone likes to be paid) is for that group’s dinners and nothing else.</p>
      </LegalSection>

      <LegalSection id="money" title="5. money between members">
        <p>Paid spots, a night cooked for pay and anything else members owe one another are paid directly between them, outside chow: cash, a bank transfer, a payment app. A pay link in chow opens another company’s app, and that payment is under that company’s terms.</p>
        <p>chow works out what the group’s own rules say is owed, and lets members mark it sent and received. Those marks are the members’ own record. They are not proof that money moved.</p>
        <p><b>chow never holds, moves or guarantees that money, and takes no cut of it.</b> A disagreement about it is between the members involved. Betterrr can’t settle it for you and doesn’t refund what one member paid another.</p>
        <p>If you take money for cooking, any tax or reporting on it is yours to deal with.</p>
      </LegalSection>

      <LegalSection id="paid" title="6. chow+ and chow host">
        <p>Where they are offered, chow has two optional subscriptions of its own. <b>chow+</b> is a person’s own, for planning recipes with AI. <b>chow host</b> is for a group’s owner, for running paid spots in the groups they own, and includes everything in chow+. Members and diners pay chow nothing to join, cook or eat.</p>
        <p><b>Each one is billed monthly in advance and renews automatically every month, at the price then current, until you cancel.</b> The price is shown on the checkout page before you pay. Payments are taken by Stripe, and chow never sees your card.</p>
        <p><b>You can cancel at any time:</b> open Your household in chow and press Manage. Cancelling stops the next renewal, and you keep the subscription until the end of the month you have paid for. We don’t refund part of a month, unless the law where you live says otherwise. Deleting your chow account ends your subscription at once, with no refund, and chow tells you so before you do it.</p>
        <p>If a payment fails, Stripe tries again for a while, and the subscription ends if it gives up. When chow host ends, the paid spots that started under it pause. Weeks already under way, and money members already owe each other, are untouched.</p>
        <p>{`If a price is going to change, we will email you at least ${LEGAL_NOTICE_DAYS} days before it applies to you, so you can cancel first. Paid groups that cook in California never need chow host.`}</p>
        <p>Nothing here takes away a right to cancel, or to a refund, that the law where you live gives you.</p>
      </LegalSection>

      <LegalSection id="ai" title="7. recipes planned with AI">
        <p>“Plan with AI” writes recipes with an AI model (Claude, made by Anthropic). A dinner whose recipe was planned this way says so.</p>
        <p><b>AI gets things wrong,</b> including quantities, cooking times and temperatures, nutrition figures (which are estimates) and whether a dish contains an allergen. Read a planned recipe through and check it before you cook or serve it. It is not medical or dietary advice.</p>
      </LegalSection>

      <LegalSection id="content" title="8. what you put on chow">
        <p>What you write on chow stays yours: names, descriptions, menus, recipes, messages. You give Betterrr permission to store it, copy it and show it as chow does (to your groups, to anyone for what a group on the map shows, and in the emails and notifications chow sends), anywhere in the world, free of charge, for as long as it is on chow, and only to run chow. Some of it stays in a group’s history after you leave, as the <a href={withBase(PRIVACY_PATH)}>privacy policy</a> explains.</p>
        <p>Only post what you have the right to share. If you send us ideas about chow, we may use them freely and owe you nothing for them.</p>
      </LegalSection>

      <LegalSection id="rules" title="9. the house rules">
        <p>On chow, don’t:</p>
        <ul>
          <li>break the law, or help anyone else to;</li>
          <li>harass, threaten or demean anyone, or post anything hateful, sexual or violent;</li>
          <li>pretend to be someone you aren’t, or list a group that isn’t real;</li>
          <li>use what you learn in a group for anything but its dinners, or try to work out the address of a group you aren’t in;</li>
          <li>advertise, send spam, or use a group to sell anything other than places at its dinners;</li>
          <li>copy chow’s listings in bulk, overload it, or try to get round its limits or its security.</li>
        </ul>
      </LegalSection>

      <LegalSection id="reports" title="10. reports, and what we may do">
        <p>Anyone signed in can report a group, a household in their group or a message in its chat. Reports go to the people who run chow, and nobody in the group is told who sent one.</p>
        <p>When we think these terms were broken, or that someone may be at risk, we may delete a message, take a group off the map, remove a household from a group (it is told when we do), or suspend or close an account. We are not able to watch everything said or done through chow, and we don’t promise to.</p>
      </LegalSection>

      <LegalSection id="ending" title="11. leaving, and closing accounts">
        <p>You can delete your account at any time from Your household. If you own a group, hand it to another host or close it first.</p>
        <p>We may suspend or close an account that seriously or repeatedly breaks these terms, puts others at risk, or that the law requires us to close. Where we reasonably can, we will warn you first. We may also change chow, or stop offering some or all of it. If we end a subscription you have paid for and you had not broken these terms, we refund the part you haven’t used.</p>
        <p>Sections 12 to 15 carry on applying after your account has gone.</p>
      </LegalSection>

      <LegalSection id="warranty" title="12. what we don’t promise">
        <p><b>chow is provided as it is and as it is available. As far as the law allows, Betterrr makes no promises or warranties about it, express or implied, including any implied warranties of merchantability, fitness for a particular purpose and non-infringement.</b></p>
        <p><b>In particular, we don’t promise that chow will always work, be secure or be free of mistakes, or that any group, host, cook, member, dinner, recipe, allergen list or money record is safe, accurate, lawful or as it was described.</b></p>
      </LegalSection>

      <LegalSection id="liability" title="13. limits on what we are liable for">
        <p><b>As far as the law allows:</b></p>
        <ul>
          <li><b>Betterrr is not liable for what members do or fail to do. That includes the food they cook, serve or eat, anything that happens at a dinner or in anyone’s home, and money they owe or pay one another.</b></li>
          <li><b>Betterrr is not liable for indirect, incidental, special, consequential or punitive losses, or for lost profits, data or goodwill.</b></li>
          <li><b>{`Betterrr’s total liability to you for everything to do with chow is limited to whichever is more: what you paid Betterrr for chow in the 12 months before the claim arose, or US$${LEGAL_FLOOR_USD}.`}</b></li>
        </ul>
        <p>Nothing in these terms limits liability that can’t lawfully be limited: for death or personal injury caused by our negligence, for fraud, or for rights the law where you live gives you as a consumer and that can’t be signed away.</p>
      </LegalSection>

      <LegalSection id="claims" title="14. claims made because of you">
        <p>If someone brings a claim against Betterrr because of food you cooked or served, a dinner you hosted, something you posted, or your breaking these terms or the law, you will cover Betterrr’s reasonable losses and costs from that claim, as far as the law allows, and except to the extent Betterrr caused the problem.</p>
      </LegalSection>

      <LegalSection id="disputes" title="15. the law, and disputes">
        <p>If something has gone wrong between you and us, <a href={mail}>email us</a> first. Most things can be sorted out that way, and we will try to within 30 days.</p>
        <p>{`These terms are governed by the laws of the State of ${LEGAL_STATE}, USA, and disputes about them or about chow go to the state or federal courts in ${LEGAL_STATE}. Either of us can use a small claims court instead.`}</p>
        <p>If you live outside the United States, you keep the protection of the consumer laws of the country you live in, and you can bring a claim in its courts.</p>
      </LegalSection>

      <LegalSection id="changes" title="16. changes to these terms">
        <p>{`We may update these terms, and the date at the top says when we last did. If a change matters, we will tell you by email or in chow at least ${LEGAL_NOTICE_DAYS} days before it applies. If you carry on using chow after that, you accept the new terms. If you don’t accept them, you can delete your account before then.`}</p>
      </LegalSection>

      <LegalSection id="rest" title="17. the rest">
        <p>These terms and the <a href={withBase(PRIVACY_PATH)}>privacy policy</a> are the whole agreement between you and Betterrr about chow. For a paid group in California, <a href={withBase(HK_PATH)}>what chow posts for home kitchens</a> applies too.</p>
        <p>If a court finds part of these terms can’t be enforced, the rest still stands. If we don’t enforce something once, we can still enforce it later. You can’t pass your account or these terms to anyone else. We may pass them to a company that takes over chow, and we will tell you if that happens. Nobody but you and Betterrr has rights under them.</p>
        <p>{`Questions, and formal notices: ${LEGAL_COMPANY}, at `}<a href={mail}>{LEGAL_EMAIL}</a>.</p>
      </LegalSection>
    </LegalPage>
  );
}
