import AppHeader from "@/components/AppHeader";
import NewProjectClient from "@/components/project/NewProjectClient";
import { requireUser } from "@/lib/requireUser";

export default async function NewProjectPage() {
  const user = await requireUser();

  return (
    <div className="flex flex-1 flex-col bg-zinc-50 font-sans dark:bg-zinc-950">
      <AppHeader email={user.email} />
      <NewProjectClient userEmail={user.email} />
    </div>
  );
}
