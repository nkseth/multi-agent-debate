import { getCurrentUserId } from "../../../../../src/auth/get-current-user";
import { loadSessionState } from "../../../../../src/orchestrator/persistence";
import { generateReport } from "../../../../../src/orchestrator/report";
import { renderMarkdown } from "../../../../../src/orchestrator/report-export";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id: sessionId } = await params;
  const userId = await getCurrentUserId(request.headers);
  if (!userId) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const state = await loadSessionState(sessionId).catch(() => null);
  if (!state || state.session.userId !== userId) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }
  if (state.session.status !== "complete") {
    return Response.json({ error: "Session is not complete yet" }, { status: 400 });
  }

  const report = await generateReport(sessionId);
  const markdown = renderMarkdown(report, report.pitch);

  return new Response(markdown, {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Content-Disposition": `attachment; filename="report-${sessionId}.md"`,
    },
  });
}
