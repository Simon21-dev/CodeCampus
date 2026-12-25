/**
 * In-memory stand-in for src/lib/rabbitmq. Published jobs are recorded, and deliver() hands a
 * message to the consumer the app registered, exactly as the broker would.
 */
import type { ConsumeMessage } from "amqplib";

export const JOBS_QUEUE = "judge.jobs";
export const RESULTS_QUEUE = "judge.results";
export const STATUS_QUEUE = "judge.status";

type Handler = (msg: ConsumeMessage) => Promise<void>;
const handlers = new Map<string, Handler>();
export const published: Array<{ queue: string; payload: any }> = [];

export const rabbitReady = () => true;
export const connectRabbit = async () => undefined;
export const publish = (queue: string, payload: unknown) => {
  published.push({ queue, payload: JSON.parse(JSON.stringify(payload)) });
};
export const consume = async (queue: string, handler: Handler) => {
  handlers.set(queue, handler);
};

export async function deliver(queue: string, payload: unknown) {
  const handler = handlers.get(queue);
  if (!handler) throw new Error(`No consumer registered for ${queue}`);
  await handler({ content: Buffer.from(JSON.stringify(payload)) } as ConsumeMessage);
}
