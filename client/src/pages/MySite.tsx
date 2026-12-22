import { useState } from "react";
import { PageHeader } from "../components/ui";
import { SiteCard } from "../components/SiteCard";
import { SiteEditor } from "../components/SiteEditor";
import { SiteImportCard } from "../components/SiteImportCard";
import { useI18n } from "../lib/i18n";

/** The business's page on the web: its address, its look, and reading an existing website into it. */
export default function MySite() {
  const { t } = useI18n();
  const [edits, setEdits] = useState(0);
  const [making, setMaking] = useState(false);
  return (
    <div className="mx-auto max-w-4xl space-y-5 p-6">
      <PageHeader title={t("mysite.title")} subtitle={t("mysite.subtitle")} />
      <SiteCard edits={edits} onMaking={setMaking} />
      {!making && <SiteEditor onSaved={() => setEdits((n) => n + 1)} />}
      <SiteImportCard />
    </div>
  );
}
