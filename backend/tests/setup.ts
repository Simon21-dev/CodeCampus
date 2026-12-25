import { prisma } from "../src/lib/prisma";
import { redis } from "../src/lib/redis";
import { startResultConsumer } from "../src/modules/judge/judge.service";
import { published } from "./fake-queue";

jest.mock("../src/lib/rabbitmq", () => jest.requireActual("./fake-queue"));

beforeAll(() => startResultConsumer());

beforeEach(async () => {
  published.length = 0;
  await prisma.$executeRaw`TRUNCATE "User", "Problem", "Contest" CASCADE`;
  const keys = [...(await redis.keys("lb:*")), ...(await redis.keys("run:*")), ...(await redis.keys("exam:*")), ...(await redis.keys("ai:*")), ...(await redis.keys("sso:*"))];
  if (keys.length) await redis.del(...keys);
});

afterAll(async () => {
  await prisma.$disconnect();
  await redis.quit();
});
