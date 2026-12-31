import { once } from "node:events";
import http from "node:http";
import type { AddressInfo } from "node:net";

export type ChatRequest = {
  model: string;
  messages: { role: string; content: string; images?: string[] }[];
  format: unknown;
  options: { num_ctx: number; num_gpu?: number };
};

/** Stands in for Ollama, so tests are quick and always get the same answer. */
export async function startFakeOllama(
  answer: (request: ChatRequest, attempt: number) => unknown,
  models: { name: string; remote_host?: string }[] = [{ name: "test-model:latest" }],
) {
  const requests: ChatRequest[] = [];
  const pictures: string[] = [];
  const server = http.createServer(async (request, response) => {
    if (request.method === "GET") return void response.end(JSON.stringify({ models }));
    let body = "";
    for await (const chunk of request) body += String(chunk);
    const chat = JSON.parse(body) as ChatRequest;
    const [picture] = chat.messages.flatMap((message) => message.images ?? []);
    if (picture) pictures.push(picture);
    else requests.push(chat);
    const reply = picture ? "A test\n pattern." : await answer(chat, requests.length);
    if (reply instanceof Error) {
      return void response.end(JSON.stringify({ error: reply.message }));
    }
    const text = typeof reply === "string" ? reply : JSON.stringify(reply);
    // Ollama sends its answer in pieces, one JSON object per line.
    for (const content of [text.slice(0, 5), text.slice(5), ""]) {
      response.write(`${JSON.stringify({ message: { role: "assistant", content } })}\n`);
    }
    response.end();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    /** Requests for a plan. */
    requests,
    /** Pictures it was asked to describe, as base64. */
    pictures,
    async stop() {
      server.closeAllConnections();
      server.close();
      await once(server, "close");
    },
  };
}
