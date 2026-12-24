import { useState } from "react";
import { PageHeader } from "../components/ui";
import { SiteCard } from "../components/SiteCard";
import { SiteEditor } from "../components/SiteEditor";
import { SiteImportCard } from "../components/SiteImportCard";
import { SitePageCard } from "../components/SitePageCard";
import { useI18n } from "../lib/i18n";

/** The business's page on the web: its address, its look, and reading an existing website into it. */
export default function MySite() {
  const { t } = useI18n();
  const [edits, setEdits] = useState(0);
  const [making, setMaking] = useState(false);
  // A page our designer built from an empty file is online: the words and photos of the standard page are not what customers see.
  const [own, setOwn] = useState(false);
  // Its address is changed in one card and opened from another.
  const [slug, setSlug] = useState("");
  return (
    <div className="mx-auto max-w-4xl space-y-5 p-6">
      <PageHeader title={t("mysite.title")} subtitle={t("mysite.subtitle")} />
      <SitePageCard onLive={(live) => { setOwn(live); setEdits((n) => n + 1); }} />
      <SiteCard edits={edits} onMaking={setMaking} onAddress={setSlug} />
      {!making && !own && <SiteEditor slug={slug} onSaved={() => setEdits((n) => n + 1)} />}
      <SiteImportCard />
    </div>
  );
}
