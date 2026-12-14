import amqplib, { Channel, ChannelModel, ConsumeMessage } from "amqplib";
import { env } from "../config/env";

export const JOBS_QUEUE = "judge.jobs";
export const RESULTS_QUEUE = "judge.results";
export const STATUS_QUEUE = "judge.status";

let conn: ChannelModel | null = null;
let channel: Channel | null = null;
const consumers: Array<{ queue: string; handler: (msg: ConsumeMessage, ch: Channel) => Promise<void> }> = [];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * One long-lived connection + channel, durable queues, persistent messages, and automatic
 * reconnect. (The original created a new channel per published message and called
 * connect() twice at import time, leaking channels and doubling consumers.)
 */
export async function connectRabbit(): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      conn = await amqplib.connect(env.RABBITMQ_URL);
      channel = await conn.createChannel();
      await channel.assertQueue(JOBS_QUEUE, { durable: true });
      await channel.assertQueue(RESULTS_QUEUE, { durable: true });
      await channel.assertQueue(STATUS_QUEUE, { durable: true });
      await channel.prefetch(20);
      conn.on("close", () => {
        console.warn("[rabbitmq] connection closed, reconnecting…");
        channel = null;
        conn = null;
        setTimeout(() => connectRabbit().catch(() => undefined), 2000);
      });
      conn.on("error", (e) => console.error("[rabbitmq]", e.message));
      for (const c of consumers) await attach(c.queue, c.handler);
      console.log("✅ RabbitMQ connected");
      return;
    } catch (e) {
      const wait = Math.min(10_000, attempt * 1000);
      console.warn(`[rabbitmq] connect failed (${(e as Error).message}); retry in ${wait}ms`);
      await sleep(wait);
    }
  }
}

async function attach(queue: string, handler: (msg: ConsumeMessage, ch: Channel) => Promise<void>) {
  const ch = channel!;
  await ch.consume(queue, async (msg) => {
    if (!msg) return;
    try {
      await handler(msg, ch);
      ch.ack(msg);
    } catch (e) {
      console.error(`[rabbitmq] handler for ${queue} failed:`, e);
      // Requeue once; a message that fails twice is dropped to avoid a poison loop.
      ch.nack(msg, false, !msg.fields.redelivered);
    }
  });
}

export async function consume(queue: string, handler: (msg: ConsumeMessage, ch: Channel) => Promise<void>) {
  consumers.push({ queue, handler });
  if (channel) await attach(queue, handler);
}

export function publish(queue: string, payload: unknown) {
  if (!channel) throw new Error("RabbitMQ is not connected");
  channel.sendToQueue(queue, Buffer.from(JSON.stringify(payload)), { persistent: true, contentType: "application/json" });
}

export const rabbitReady = () => channel !== null;
