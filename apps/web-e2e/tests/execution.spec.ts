import { expect, test, type Page } from "@playwright/test";

const ARGUMENT =
	"Mandatory voting strengthens civic responsibility and makes legislatures more representative of the population they serve.";

const register = async (page: Page, displayName: string): Promise<void> => {
	const email = `execution-${Date.now()}-${Math.random().toString(16).slice(2)}@example.com`;

	await page.goto("/register");
	await page.getByLabel("Display name").fill(displayName);
	await page.getByLabel("Email").fill(email);
	await page.getByLabel("Password", { exact: true }).fill("Password123!");
	await page.getByLabel("Confirm password").fill("Password123!");
	await page.getByRole("button", { name: "Create account" }).click();
	await expect(page).toHaveURL(/\/profile$/);
};

const publishRoom = async (page: Page, title: string): Promise<string> => {
	await page.goto("/rooms/new");
	await page.getByLabel("Title").fill(title);
	await page.getByLabel("Motion").fill("This house would make voting mandatory");
	await page.getByLabel("Team size").fill("1");
	await page.getByLabel("Rounds").fill("2");
	await page.getByRole("button", { name: "Create draft" }).click();
	await expect(page).toHaveURL(/\/rooms\/[0-9a-f-]+$/);

	await page.getByRole("button", { name: "Publish debate" }).click();
	await expect(page.getByText("Open", { exact: true })).toBeVisible();

	return page.url();
};

const joinAsParticipant = async (
	page: Page,
	roomUrl: string,
	displayName: string,
): Promise<void> => {
	await register(page, displayName);
	await page.goto(roomUrl);
	await page.getByRole("button", { name: "Join as participant" }).click();
	await expect(page.getByRole("button", { name: "Leave debate" })).toBeVisible();
};

const joinAsSpectator = async (page: Page, roomUrl: string, displayName: string): Promise<void> => {
	await register(page, displayName);
	await page.goto(roomUrl);
	await page.getByRole("button", { name: "Join as spectator" }).click();
	await expect(page.getByRole("button", { name: "Leave debate" })).toBeVisible();
};

const submitArgument = async (page: Page, roomUrl: string, content: string): Promise<void> => {
	await page.goto(roomUrl);
	await page.getByLabel("Your argument").fill(content);
	await page.getByRole("button", { name: "Submit argument" }).click();
	await expect(page.getByText("Your argument", { exact: true }).first()).toBeVisible();
};

test("persists and restores argument drafts across reloads", async ({ browser }) => {
	const hostContext = await browser.newContext();
	const hostPage = await hostContext.newPage();
	await register(hostPage, "Draft Host");
	const roomUrl = await publishRoom(hostPage, `E2E Drafts ${Date.now()}`);

	const memberOneContext = await browser.newContext();
	const memberOnePage = await memberOneContext.newPage();
	await joinAsParticipant(memberOnePage, roomUrl, "Draft Member One");

	const memberTwoContext = await browser.newContext();
	const memberTwoPage = await memberTwoContext.newPage();
	await joinAsParticipant(memberTwoPage, roomUrl, "Draft Member Two");

	await hostPage.reload();
	await hostPage.getByRole("button", { name: "Auto-assign teams" }).click();
	await hostPage.getByRole("button", { name: "Finalize teams" }).click();
	await hostPage.getByRole("button", { name: "Start debate" }).click();
	await expect(hostPage.getByText("Submissions open", { exact: true })).toBeVisible();

	await memberOnePage.goto(roomUrl);
	const textarea = memberOnePage.getByLabel("Your argument");
	await textarea.fill("A partially written argument that should survive a refresh.");
	await memberOnePage.reload();
	await expect(memberOnePage.getByLabel("Your argument")).toHaveValue(
		"A partially written argument that should survive a refresh.",
	);
	await expect(memberOnePage.getByText("Draft restored from this browser.")).toBeVisible();

	await memberOnePage.getByRole("button", { name: "Discard draft" }).click();
	await expect(memberOnePage.getByLabel("Your argument")).toHaveValue("");
	await expect(memberOnePage.getByText("Draft restored from this browser.")).toHaveCount(0);

	await memberOnePage.getByLabel("Your argument").fill(ARGUMENT);
	await memberOnePage.reload();
	await expect(memberOnePage.getByLabel("Your argument")).toHaveValue(ARGUMENT);
	await memberOnePage.getByRole("button", { name: "Submit argument" }).click();
	await expect(memberOnePage.getByText("Your argument", { exact: true }).first()).toBeVisible();
	await expect
		.poll(() =>
			memberOnePage.evaluate(
				() =>
					Object.keys(window.localStorage).filter((key) =>
						key.startsWith("debate-platform:argument-draft:"),
					).length,
			),
		)
		.toBe(0);

	await hostContext.close();
	await memberOneContext.close();
	await memberTwoContext.close();
});

test("runs submissions, spectator voting and round advancement", async ({ browser }) => {
	const hostContext = await browser.newContext();
	const hostPage = await hostContext.newPage();
	await register(hostPage, "Execution Host");
	const roomUrl = await publishRoom(hostPage, `E2E Execution ${Date.now()}`);

	const memberOneContext = await browser.newContext();
	const memberOnePage = await memberOneContext.newPage();
	await joinAsParticipant(memberOnePage, roomUrl, "Exec Member One");

	const memberTwoContext = await browser.newContext();
	const memberTwoPage = await memberTwoContext.newPage();
	await joinAsParticipant(memberTwoPage, roomUrl, "Exec Member Two");

	const spectatorContext = await browser.newContext();
	const spectatorPage = await spectatorContext.newPage();
	await joinAsSpectator(spectatorPage, roomUrl, "Exec Spectator");

	await hostPage.reload();
	await hostPage.getByRole("button", { name: "Auto-assign teams" }).click();
	await hostPage.getByRole("button", { name: "Finalize teams" }).click();
	await expect(hostPage.getByText(/Teams finalized/).first()).toBeVisible();

	await hostPage.getByRole("button", { name: "Start debate" }).click();
	await expect(hostPage.getByText("Round 1", { exact: true }).first()).toBeVisible();
	await expect(hostPage.getByText("Submissions open", { exact: true })).toBeVisible();
	await expect(hostPage.getByRole("button", { name: "Start voting" })).toBeDisabled();

	await submitArgument(memberOnePage, roomUrl, ARGUMENT);
	await submitArgument(memberTwoPage, roomUrl, ARGUMENT);

	await hostPage.reload();
	const startVotingButton = hostPage.getByRole("button", { name: "Start voting" });
	await expect(startVotingButton).toBeEnabled();
	await startVotingButton.click();
	await expect(hostPage.getByText("Voting open", { exact: true })).toBeVisible();

	await spectatorPage.reload();
	await spectatorPage.getByRole("button", { name: "Vote PRO" }).click();
	await expect(spectatorPage.getByText("Your vote: PRO")).toBeVisible();
	await expect(spectatorPage.getByRole("button", { name: "Vote PRO" })).toHaveCount(0);

	await hostPage.reload();
	await expect(hostPage.getByTestId("vote-pro")).toHaveText("1");
	await expect(hostPage.getByTestId("vote-total")).toHaveText("1");

	await hostPage.getByRole("button", { name: "Close voting" }).click();
	await expect(hostPage.getByText("Round 2", { exact: true }).first()).toBeVisible();
	await expect(hostPage.getByText("Closed", { exact: true })).toBeVisible();
	await expect(hostPage.getByText("Submissions open", { exact: true })).toBeVisible();

	await memberOnePage.reload();
	await expect(memberOnePage.getByLabel("Your argument")).toBeVisible();

	await hostContext.close();
	await memberOneContext.close();
	await memberTwoContext.close();
	await spectatorContext.close();
});
