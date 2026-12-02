export type ReportPreview = {
  job_id: string;
  run_id: string;
  text: string;
  stage: string;
  section_id?: string;
};

/** Decode complete SSE frames only; network chunks may split UTF-8 or JSON. */
export async function readReportStream(
  response: Response,
  onUpdate: (items: ReportPreview[]) => void,
) {
  if (!response.ok || !response.body) throw new Error("Live preview unavailable");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let end;
      while ((end = buffer.indexOf("\n\n")) !== -1) {
        const frame = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        const data = frame.split("\n").filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trimStart()).join("\n");
        if (data) onUpdate(JSON.parse(data).items);
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
