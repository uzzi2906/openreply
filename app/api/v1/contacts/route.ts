import { authenticateService } from "@/lib/integrations/auth";
import { listContacts } from "@/lib/integrations/monitor";
import { apiError, checkOrigin } from "@/lib/integrations/http";

export async function GET(request: Request) {
  try {
    checkOrigin(request);
    const context = await authenticateService(request);
    const q = new URL(request.url).searchParams;
    const data = await listContacts(context);
    return Response.json({ data }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiError(error); }
}
