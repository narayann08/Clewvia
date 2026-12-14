import { redirect } from "next/navigation";
import { after, type NextRequest } from "next/server";
import { runAnalysis } from "@/lib/pipeline/run";
import { parseRepositoryAddress } from "@/lib/repository-address";
import { openAnalysis } from "@/lib/runs";

// Where the landing page's field goes. The repository is in the URL so that it
// survives sign-in and setting up a workspace, which the proxy sends people
// through first. It's a GET that can start a run, which is safe to repeat:
// a repository that already has an analysis is opened, never run again.
export async function GET(request: NextRequest) {
  const repository = parseRepositoryAddress(request.nextUrl.searchParams.get("repository") ?? "");
  // The field checks this before anyone is asked to sign in, so only an
  // address typed into the URL by hand gets here.
  if ("error" in repository) return new Response(repository.error, { status: 400 });

  const { id, run } = await openAnalysis(repository);
  if (run !== null) after(() => runAnalysis(run));
  redirect(`/analyses/${id}`);
}
