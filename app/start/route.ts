import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { parseRepositoryAddress } from "@/lib/repository-address";
import { existingAnalysis } from "@/lib/data/runs";

// Where the landing page's field goes. The repository is in the URL so that it
// survives sign-in and setting up a workspace, which the proxy sends people
// through first. Any site can link here, so it starts nothing: it opens the
// analysis there already is, or puts the repository in the dashboard's field,
// where running it takes a press.
export async function GET(request: NextRequest) {
  const repository = parseRepositoryAddress(request.nextUrl.searchParams.get("repository") ?? "");
  // The field checks this before anyone is asked to sign in, so only an
  // address typed into the URL by hand gets here.
  if ("error" in repository) return new Response(repository.error, { status: 400 });

  const id = await existingAnalysis(repository);
  if (id !== null) redirect(`/analyses/${id}`);
  redirect(`/?${new URLSearchParams({ repository: `github.com/${repository.owner}/${repository.name}` })}`);
}
