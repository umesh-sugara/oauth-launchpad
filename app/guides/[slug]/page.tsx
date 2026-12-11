import { notFound } from "next/navigation";
import { GuideView } from "@/components/GuideView";
import { loadGuide, loadLibrary } from "@/lib/library";

export function generateStaticParams() {
  return loadLibrary().map((g) => ({ slug: g.slug }));
}

export default async function GuidePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const guide = loadGuide(slug);
  if (!guide) notFound();
  return <GuideView guide={guide} />;
}
