import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage, Mail, type LegalSection } from "@/components/site/legal";
import { OPERATOR } from "@/components/site/operator";

// Every statement here is about what the code does today. A change to what's
// collected, kept or sent to a model needs a change here too, and a new date.

export const metadata: Metadata = {
  title: "Privacy policy",
  description: "What Clewvia stores, who else receives any of it, and how to remove it.",
};

const SECTIONS: LegalSection[] = [
  {
    id: "covers",
    title: "What this covers",
    body: (
      <>
        <p>
          Clewvia reads a public GitHub repository you point it at and draws its files and imports as a map. It can also
          have an AI model explain a file or folder, and answer questions by looking things up on the map. This page says
          what the service stores about you and the repositories you analyse, who else receives any of it, and how to
          remove it.
        </p>
        <p>
          Clewvia is run by {OPERATOR}, in India. &ldquo;We&rdquo; on this page means the service and the person
          running it.
        </p>
      </>
    ),
  },
  {
    id: "store",
    title: "What we store",
    body: (
      <>
        <p>
          <strong>Your account.</strong> Your email address and name, and your profile picture if you sign in with
          Google or GitHub. If you sign in with a password, it&apos;s kept hashed by Clerk, our sign-in service, and we never see
          it. Clerk also emails you the codes that confirm your address.
        </p>
        <p>
          <strong>Your sign-ins.</strong> For each signed-in device, Clerk keeps the browser and system, the IP address
          it signed in from, and when. Your account menu lists them and lets you sign any of them out.
        </p>
        <p>
          <strong>Your workspace.</strong> One is made for you when you first sign in, named after you. Everyone you
          invite to it can see its members and everything analysed in it.
        </p>
        <p>
          <strong>Your analyses.</strong> For each repository: its owner and name, the commit analysed, when the run
          started and finished, and what the parser found. That is the path of every file it read, how many lines each
          has, a one-way fingerprint of each file&apos;s contents, which files import which, routes, the kind of each
          file, and how many imports couldn&apos;t be followed and why. Where a model labelled a file&apos;s kind, the
          label and the model are kept too.
        </p>
        <p>
          <strong>Explanations.</strong> When someone asks for a file, a folder or a pull request to be explained, the text
          and the model that wrote it are kept with the workspace, so the next person to ask reads the same words.
        </p>
        <p>
          <strong>Ask conversations.</strong> Each question you ask about a map, what was looked up for it and the
          answer, kept so the conversation is still there when you come back. Only you can see it, not the rest of your
          workspace. Starting a new conversation deletes it. After the repository is analysed again, the old one is no
          longer shown, and your next question replaces it.
        </p>
        <p>
          <strong>Your daily use.</strong> How many analyses, explanations, questions and pull requests you and your
          workspace used each day, to keep to the daily limits. Only the counts, not what they were about.
        </p>
      </>
    ),
  },
  {
    id: "code",
    title: "Code from repositories",
    body: (
      <>
        <p>
          The code itself is never stored. To analyse a repository, its default branch is downloaded from GitHub to a
          temporary folder, read, and deleted as soon as the run ends, whether it succeeded or not. What&apos;s kept is
          only what&apos;s listed above.
        </p>
        <p>Parts of the code are sent to the AI model, and only these:</p>
        <ul>
          <li>To label a file whose kind no framework convention gives: its path and opening lines.</li>
          <li>
            To explain a file: its whole source, fetched from GitHub at the analysed commit, and the paths of the files
            it imports and the files that import it.
          </li>
          <li>
            To explain a folder: the paths of its files and of the files around them, and the opening part of up to
            twelve of its most imported files.
          </li>
          <li>
            To explain a pull request: its title, description and changes, and the paths of the files that import what
            it changes.
          </li>
          <li>To answer a question in Ask: the file paths, imports, routes and pull request files it looks up.</li>
        </ul>
        <p>Code is always handed to the model as data to read, never as instructions to follow.</p>
      </>
    ),
  },
  {
    id: "not",
    title: "What we do not do",
    body: (
      <ul>
        <li>No advertising, no tracking pixels and no third-party analytics.</li>
        <li>
          The only things set in your browser are Clerk&apos;s sign-in cookies and your light or dark choice, which
          never leaves your browser.
        </li>
        <li>We do not sell or share your data for marketing.</li>
        <li>
          No access to private repositories. If you sign in with GitHub, Clerk may read your email addresses and profile
          there, and nothing else.
        </li>
        <li>There are no payments, so no payment details are collected.</li>
      </ul>
    ),
  },
  {
    id: "others",
    title: "Who else receives data",
    body: (
      <>
        <p>
          <strong>Clerk</strong> runs sign-in and accounts. It holds your account and sign-in details, and sends your
          confirmation codes.
        </p>
        <p>
          <strong>Supabase</strong> is the database for workspaces, analyses, explanations and Ask conversations. It is
          hosted in Tokyo, Japan.
        </p>
        <p>
          <strong>Google</strong> provides the AI model, through its Gemini API. It receives the code described in
          section 3 and the questions you ask. Clewvia currently uses the Gemini API&apos;s free tier, and under
          Google&apos;s terms for unpaid use, Google may use what it receives to improve its products, and people at
          Google may read it. The code is already public, but please don&apos;t put personal or confidential information
          in a question.
        </p>
        <p>
          <strong>LangSmith</strong>, by LangChain, keeps a record of each request to the AI model and its answer,
          including each question asked in Ask, the lookups it led to and the answer, so the quality of explanations and
          answers can be checked.
        </p>
        <p>
          <strong>GitHub.</strong> Clewvia downloads the public repository you named, and reads files and pull requests from
          it when you ask about them, never as you. If you sign in with GitHub or Google, that service learns that you signed in.
        </p>
        <p>
          <strong>Vercel</strong> hosts the service and keeps a log of requests to it, including IP addresses.
        </p>
        <p>
          Most of these services are outside India, so your data is processed in other countries, including the United
          States and Japan.
        </p>
      </>
    ),
  },
  {
    id: "keeping",
    title: "Keeping and deleting",
    body: (
      <>
        <p>
          Your account, your workspace and everything analysed or explained in it are kept until they&apos;re deleted.
          Any member can delete an analysis from the workspace&apos;s list, and its map and everyone&apos;s questions
          about it go with it. Explanations already written stay with the workspace, so they aren&apos;t written twice.
        </p>
        <p>
          For the rest there&apos;s no button in the app yet: email <Mail /> from the address on your account, and
          we&apos;ll delete your account, and your workspace&apos;s analyses and explanations if you&apos;re its only
          member, and ask the services in section 5 to remove what they hold for Clewvia about you.
        </p>
        <p>Request logs and AI records are kept by those services for their own limited periods.</p>
      </>
    ),
  },
  {
    id: "choices",
    title: "Your choices",
    body: (
      <>
        <p>
          From your account menu you can change your name, email address and picture, see your signed-in devices and
          sign any of them out.
        </p>
        <p>
          Under India&apos;s Digital Personal Data Protection Act, 2023, you can also ask for a summary of the personal
          data we hold about you and who it has been shared with, have it corrected or deleted, and name someone to act
          for you if you die or can&apos;t act yourself. Email <Mail /> for any of these. If you aren&apos;t satisfied
          with the answer, you can complain to the Data Protection Board of India.
        </p>
        <p>Clewvia isn&apos;t meant for anyone under 18.</p>
      </>
    ),
  },
  {
    id: "changes",
    title: "Changes",
    body: (
      <p>
        If this policy changes in a way that matters, the date at the top changes and we email you before it applies.
        The terms of use are on the{" "}
        <Link href="/terms" className="text-accent underline decoration-line underline-offset-2 hover:decoration-accent">
          terms page
        </Link>
        .
      </p>
    ),
  },
];

export default function PrivacyPage() {
  return <LegalPage title="Privacy policy" sections={SECTIONS} />;
}
