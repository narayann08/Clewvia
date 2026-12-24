import { NoPage } from "@/components/site/no-page";
import { PAGE } from "@/components/ui/page";

// An analysis that isn't there, under the app's own bar.
export default function NotFound() {
  return (
    <main className={`${PAGE} overflow-y-auto`}>
      <div className="mx-auto max-w-[1080px] px-6 pt-24 pb-12 max-md:px-4 max-md:pt-10">
        <NoPage />
      </div>
    </main>
  );
}
