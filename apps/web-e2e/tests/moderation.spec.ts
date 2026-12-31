import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";

const PRO_ARGUMENT =
	"Mandatory voting strengthens civic responsibility and makes legislatures more representative of the population they serve.";
const CONTRA_ARGUMENT =
	"Mandatory voting undermines informed choice by forcing uninformed citizens to cast ballots on complex policy questions.";
const HIDE_REASON = "Off-topic argument hidden from the round.";

const databaseUrl = process.env.DATABASE_URL ?? "postgresql://app:app@localhost:5434/app";

const register = async (page: Page, displayName: string): Promise<string> => {
	const email = `moderation-${Date.now()}-${Math.random().toString(16).slice(2)}@example.com`;

	await page.goto("/register");
	await page.getByLabel("Display name").fill(displayName);
	await page.getByLabel("Email").fill(email);
	await page.getByLabel("Password", { exact: true }).fill("Password123!");
	await page.getByLabel("Confirm password").fill("Password123!");
	await page.getByRole("button", { name: "Create account" }).click();
	await expect(page).toHaveURL(/\/profile$/);

	return email;
};

const publishRoom = async (page: Page, title: string): Promise<string> => {
	await page.goto("/rooms/new");
	await page.getByLabel("Title").fill(title);
	await page.getByLabel("Motion").fill("This house would make voting mandatory");
	await page.getByLabel("Team size").fill("1");
	await page.getByLabel("Rounds").fill("1");
	await page.getByRole("button", { name: "Create draft" }).click();
	await expect(page).toHaveURL(/\/rooms\/[0-9a-f-]+$/);

	await page.getByRole("button", { name: "Publish debate" }).click();
	await expect(page.getByText("Open", { exact: true })).toBeVisible();

	return page.url();
};

const join = async (page: Page, roomUrl: string, displayName: string): Promise<void> => {
	await register(page, displayName);
	await page.goto(roomUrl);
	await page.getByRole("button", { name: "Join as participant" }).click();
	await expect(page.getByRole("button", { name: "Leave debate" })).toBeVisible();
};

test("hides a reported submission from the moderation queue and public view", async ({
	browser,
}) => {
	const adminContext = await browser.newContext();
	const adminPage = await adminContext.newPage();
	const adminEmail = await register(adminPage, "Moderation Admin");

	const db = new Client({ connectionString: databaseUrl });
	await db.connect();
	try {
		await db.query("update users set role = 'ADMIN', two_factor_enabled = true where email = $1", [
			adminEmail,
		]);
	} finally {
		await db.end();
	}

	const hostContext = await browser.newContext();
	const hostPage = await hostContext.newPage();
	await register(hostPage, "Moderation Host");
	const roomTitle = `E2E Moderation ${Date.now()}`;
	const roomUrl = await publishRoom(hostPage, roomTitle);

	const reporterContext = await browser.newContext();
	const reporterPage = await reporterContext.newPage();
	await join(reporterPage, roomUrl, "Moderation Reporter");

	const authorContext = await browser.newContext();
	const authorPage = await authorContext.newPage();
	await join(authorPage, roomUrl, "Moderation Author");

	await hostPage.reload();
	await hostPage.getByRole("button", { name: "Auto-assign teams" }).click();
	await hostPage.getByRole("button", { name: "Finalize teams" }).click();
	await hostPage.getByRole("button", { name: "Start debate" }).click();

	await reporterPage.goto(roomUrl);
	await reporterPage.getByLabel("Your argument").fill(PRO_ARGUMENT);
	await reporterPage.getByRole("button", { name: "Submit argument" }).click();
	await expect(reporterPage.getByText("Your argument", { exact: true }).first()).toBeVisible();

	await authorPage.goto(roomUrl);
	await authorPage.getByLabel("Your argument").fill(CONTRA_ARGUMENT);
	await authorPage.getByRole("button", { name: "Submit argument" }).click();
	await expect(authorPage.getByText("Your argument", { exact: true }).first()).toBeVisible();

	await hostPage.reload();
	await hostPage.getByRole("button", { name: "Start voting" }).click();
	await expect(hostPage.getByText("Voting open", { exact: true })).toBeVisible();

	await hostPage.reload();
	await hostPage.getByRole("button", { name: "Close voting" }).click();
	await expect(hostPage.getByText("Closed", { exact: true })).toBeVisible();

	await reporterPage.goto(roomUrl);
	await reporterPage.getByLabel("Target").click();
	await reporterPage.getByRole("option").filter({ hasText: "Moderation Author" }).click();
	await reporterPage.getByLabel("Category").click();
	await reporterPage.getByRole("option", { name: "Off topic" }).click();
	await reporterPage
		.getByLabel("Details")
		.fill("This argument does not respond to the motion being debated.");
	await reporterPage.getByRole("button", { name: "Submit report" }).click();
	await expect(reporterPage.getByText(/Report submitted/)).toBeVisible();

	await adminPage.goto("/moderation");
	await expect(adminPage.getByRole("heading", { name: "Moderation queue" })).toBeVisible();

	const pendingCard = adminPage.getByTestId("report-card").filter({ hasText: roomTitle });
	await expect(pendingCard).toBeVisible();
	const submissionPanel = pendingCard.getByTestId("report-submission");
	await expect(submissionPanel).toContainText("Moderation Author");
	await expect(submissionPanel).toContainText(CONTRA_ARGUMENT);

	await pendingCard.getByLabel("Hide reported submission").check();
	await pendingCard.getByLabel("Resolution note").fill(HIDE_REASON);
	await pendingCard.getByRole("button", { name: "Hide submission & mark actioned" }).click();
	await expect(pendingCard).toHaveCount(0);

	await adminPage.getByRole("button", { name: "Actioned", exact: true }).click();
	const actionedCard = adminPage.getByTestId("report-card").filter({ hasText: roomTitle });
	await expect(actionedCard).toBeVisible();
	await expect(actionedCard.getByText("Hidden from public view")).toBeVisible();
	await expect(actionedCard.getByText(`Hide reason: ${HIDE_REASON}`)).toBeVisible();
	await expect(actionedCard.getByText(`Resolution note: ${HIDE_REASON}`)).toBeVisible();

	await reporterPage.goto(roomUrl);
	await expect(reporterPage.getByText(PRO_ARGUMENT).first()).toBeVisible();
	await expect(reporterPage.getByText(CONTRA_ARGUMENT)).toHaveCount(0);

	await authorPage.goto(roomUrl);
	await expect(authorPage.getByText(CONTRA_ARGUMENT).first()).toBeVisible();
	await expect(authorPage.getByText("Hidden by moderator").first()).toBeVisible();
	await expect(authorPage.getByText(`Reason: ${HIDE_REASON}`).first()).toBeVisible();

	await adminPage.goto("/audit");
	await expect(adminPage.getByRole("heading", { name: "Audit log" })).toBeVisible();
	await adminPage.getByLabel("Filter by action").fill("report.resolve");
	await adminPage.getByRole("button", { name: "Apply filter" }).click();
	await expect(adminPage.getByText("report.resolve", { exact: true }).first()).toBeVisible();
	await adminPage.getByLabel("Filter by action").fill("no.such.action");
	await adminPage.getByRole("button", { name: "Apply filter" }).click();
	await expect(adminPage.getByText("No audit events match this filter.")).toBeVisible();

	await adminContext.close();
	await hostContext.close();
	await reporterContext.close();
	await authorContext.close();
});
