import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage, Mail, type LegalSection } from "@/components/site/legal";
import { OPERATOR } from "@/components/site/operator";

export const metadata: Metadata = {
  title: "Terms of use",
  description: "The terms for using Clewvia.",
};

const LINK = "text-accent underline decoration-line underline-offset-2 hover:decoration-accent";

const SECTIONS: LegalSection[] = [
  {
    id: "agreeing",
    title: "Agreeing to these terms",
    body: (
      <p>
        Clewvia is run by {OPERATOR}, in India (&ldquo;we&rdquo;). By creating an account or using Clewvia you agree to
        these terms and to the{" "}
        <Link href="/privacy" className={LINK}>
          privacy policy
        </Link>
        . You need to be at least 18. If you don&apos;t agree, please don&apos;t use it.
      </p>
    ),
  },
  {
    id: "service",
    title: "The service",
    body: (
      <p>
        Clewvia reads a public TypeScript or JavaScript repository on GitHub and draws its files and imports as a map,
        and can have an AI model explain a file or answer questions about the map. It is free. We may change it, limit
        how much anyone can use it, or stop it, and we don&apos;t promise it will always be available.
      </p>
    ),
  },
  {
    id: "account",
    title: "Your account and workspace",
    body: (
      <p>
        Keep your sign-in secure: what happens under your account is your responsibility. Everyone in a workspace can
        open its analyses and explanations, and run an analysis again or delete it, so only invite people you trust with
        them.
      </p>
    ),
  },
  {
    id: "use",
    title: "Using it fairly",
    body: (
      <>
        <p>Please don&apos;t:</p>
        <ul>
          <li>use Clewvia in a way that breaks the law or GitHub&apos;s terms</li>
          <li>start analyses in bulk or by script, get round a usage limit, or do anything else meant to overload it</li>
          <li>try to reach data that isn&apos;t yours, or test its security without our written permission</li>
          <li>put personal or confidential information in a question</li>
        </ul>
        <p>We may suspend or close an account that does.</p>
      </>
    ),
  },
  {
    id: "code",
    title: "The code you analyse",
    body: (
      <p>
        Repositories belong to their owners and stay under their own licences. Clewvia reads public code the way anyone
        visiting GitHub can, to work out its structure, and doesn&apos;t keep the code itself. Analysing a repository
        gives neither you nor us any right to its code.
      </p>
    ),
  },
  {
    id: "ai",
    title: "AI explanations and answers",
    body: (
      <p>
        Every line on the map is an import the parser followed to a real file, and one it couldn&apos;t follow is counted
        rather than drawn. Explanations, answers, and file kinds marked &ldquo;labelled by AI&rdquo; are written by an AI
        model. They&apos;re held to what the parser found, but they can still be wrong or incomplete. They aren&apos;t
        professional advice: check anything important against the code.
      </p>
    ),
  },
  {
    id: "ours",
    title: "Clewvia itself",
    body: (
      <p>
        The app, its design and its name belong to {OPERATOR}. These terms let you use it, not copy it or its look.
      </p>
    ),
  },
  {
    id: "liability",
    title: "No guarantees, and limits on liability",
    body: (
      <>
        <p>
          Clewvia is provided &ldquo;as is&rdquo; and &ldquo;as available&rdquo;. As far as the law allows, we give no
          guarantee that it will be accurate, complete, uninterrupted, or fit for a particular purpose.
        </p>
        <p>
          As far as the law allows, we aren&apos;t liable for indirect or consequential loss, or for loss of data,
          profit or business, that comes from using Clewvia or relying on what it shows. Because it is free, our total
          liability to you for anything to do with it is limited to ₹1,000. Nothing here limits a liability the law
          doesn&apos;t allow to be limited, or your rights as a consumer under Indian law.
        </p>
      </>
    ),
  },
  {
    id: "ending",
    title: "Ending",
    body: (
      <p>
        You can stop using Clewvia at any time, and have your account and data deleted by emailing <Mail />. We may close
        an account that breaks these terms, or close Clewvia altogether, and will try to tell you by email first.
      </p>
    ),
  },
  {
    id: "law",
    title: "Changes, law and contact",
    body: (
      <>
        <p>
          If these terms change in a way that matters, the date at the top changes and we email you before it applies.
          Using Clewvia after that means you accept them.
        </p>
        <p>
          These terms are governed by the laws of India, and disputes go to the courts of India. Before that, please
          email <Mail />, and we&apos;ll try to sort it out.
        </p>
      </>
    ),
  },
];

export default function TermsPage() {
  return <LegalPage title="Terms of use" sections={SECTIONS} />;
}
