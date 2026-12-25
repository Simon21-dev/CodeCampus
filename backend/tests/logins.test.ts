import ExcelJS from "exceljs";
import { prisma } from "../src/lib/prisma";
import { PASSWORD, as, cookie, createUser, post } from "./helpers";

const UA = { laptop: "Mozilla/5.0 (Windows NT 10.0) Chrome/140.0 Safari/537.36 Edg/140.0", phone: "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) Version/19.0 Mobile/15E148 Safari/604.1" };
const login = async (email: string, ua: string) => cookie(await post("/auth/student/login", { email, password: PASSWORD }).set("User-Agent", ua), "cc_refresh")!;

describe("login history", () => {
  it("stores login time, logout time and device in the database", async () => {
    const user = await createUser();
    const laptop = await login(user.email, UA.laptop);
    await login(user.email, UA.phone);
    await post("/auth/logout", undefined, [laptop]);

    const rows = await prisma.loginActivity.findMany({ where: { userId: user.id }, orderBy: { loginAt: "asc" } });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ deviceType: "LAPTOP", deviceName: "Edge on Windows", client: "BROWSER", logoutReason: "LOGOUT", logoutAt: expect.any(Date), ip: expect.any(String) });
    expect(rows[1]).toMatchObject({ deviceType: "PHONE", deviceName: "Safari on iOS", logoutAt: null });
  });

  it("keeps one record per login however often the session refreshes", async () => {
    const user = await createUser();
    const token = await login(user.email, UA.laptop);
    const next = cookie(await post("/auth/refresh", undefined, [token]), "cc_refresh")!;
    await post("/auth/logout", undefined, [next]);
    const rows = await prisma.loginActivity.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0].logoutReason).toBe("LOGOUT");
  });

  it("records forced sign-outs, and closes logins whose session ran out", async () => {
    const admin = as(await createUser("ADMIN"));
    const [a, b] = [await createUser(), await createUser()];
    await login(a.email, UA.laptop);
    await login(b.email, UA.laptop);
    await admin.patch(`/users/${a.id}`, { isActive: false });
    await prisma.session.updateMany({ where: { userId: b.id }, data: { expiresAt: new Date(Date.now() - 1000) } });

    const { rows } = (await admin.get("/users/logins")).body.Data;
    const reason = Object.fromEntries(rows.map((r: any) => [r.user.id, r.logoutReason]));
    expect(reason).toEqual({ [a.id]: "ACCOUNT_CHANGED", [b.id]: "EXPIRED" });
  });

  it("does not close a login that is still valid", async () => {
    const user = await createUser();
    await login(user.email, UA.laptop);
    const { rows } = (await as(await createUser("ADMIN")).get("/users/logins?online=true")).body.Data;
    expect(rows).toHaveLength(1);
  });

  it("filters by batch and exports to Excel, for faculty only", async () => {
    const [x, y] = [await createUser("STUDENT", { batch: "CSE-2022" }), await createUser("STUDENT", { batch: "ECE-2022" })];
    await login(x.email, UA.laptop);
    await login(y.email, UA.laptop);
    const admin = as(await createUser("ADMIN"));
    expect((await admin.get("/users/logins?batch=CSE-2022")).body.Data.total).toBe(1);
    expect((await admin.get("/users/logins?from=2000-01-01&to=2000-01-02")).body.Data.total).toBe(0);
    expect((await as(x).get("/users/logins")).status).toBe(403);
    expect((await as(x).get("/users/logins/export")).status).toBe(403);

    const res = await admin.get("/users/logins/export?batch=CSE-2022").buffer(true).parse((r, cb) => { const c: Buffer[] = []; r.on("data", (d) => c.push(d)); r.on("end", () => cb(null, Buffer.concat(c))); });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body);
    expect(wb.getWorksheet("Logins")!.getRow(2).getCell(3).value).toBe(x.email);
    expect(wb.getWorksheet("Logins")!.rowCount).toBe(2);
  });
});
