import { notFound, redirect } from "next/navigation";
import { getShellData } from "@/lib/dashboard";

export default async function ProjectEditorPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const [{ projectId }, shell] = await Promise.all([params, getShellData()]);
  if (!shell) redirect("/login");

  const project = shell.projects.find((item) => item.id === projectId);
  if (!project) notFound();

  const pages = `/dashboard/projects/${project.id}/pages`;
  redirect(project.homepageId ? `${pages}/${project.homepageId}` : pages);
}
