import { getViewer } from "@/lib/viewer";
export async function GET() {
  const viewer = await getViewer();
  return Response.json(
    viewer ? { name: viewer.name, initials: viewer.initials } : null,
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
