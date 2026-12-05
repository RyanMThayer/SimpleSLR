import AppHeader from "@/components/AppHeader";
import ConceptCheckClient from "@/components/project/ConceptCheckClient";
import { getProject } from "@/lib/getProject";

export default async function ConceptCheckPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { user, project } = await getProject(id);

  return (
    <div className="flex flex-1 flex-col bg-zinc-50 font-sans dark:bg-zinc-950">
      <AppHeader email={user.email} projectName={project.name} projectId={project.id} />
      <ConceptCheckClient project={project} userId={user.id} />
    </div>
  );
}
