import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";

const databaseUrl = process.env.DATABASE_URL ?? "postgresql://app:app@localhost:5434/app";

const PRO_ARGUMENT =
	"Mandatory voting strengthens civic responsibility and makes legislatures more representative of the population they serve.";

const register = async (page: Page, displayName: string): Promise<string> => {
	const email = `profile-${Date.now()}-${Math.random().toString(16).slice(2)}@example.com`;

	await page.goto("/register");
	await page.getByLabel("Display name").fill(displayName);
	await page.getByLabel("Email").fill(email);
	await page.getByLabel("Password", { exact: true }).fill("Password123!");
	await page.getByLabel("Confirm password").fill("Password123!");
	await page.getByRole("button", { name: "Create account" }).click();
	await expect(page).toHaveURL(/\/profile$/);

	return email;
};

const updateProfile = async (
	page: Page,
	input: { readonly displayName: string; readonly username: string; readonly bio: string },
): Promise<void> => {
	await page.goto("/profile");
	await page.getByLabel("Display name").fill(input.displayName);
	await page.getByLabel("Username").fill(input.username);
	await page.getByLabel("Bio").fill(input.bio);
	await page.getByRole("button", { name: "Save profile" }).click();
	await expect(page.getByText("Profile updated")).toBeVisible();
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

test("shows public profile activity and links from debates and room members", async ({
	browser,
}) => {
	const suffix = `${Date.now()}`.slice(-8);
	const hostUsername = `profile_host_${suffix}`;
	const proUsername = `profile_pro_${suffix}`;
	const roomTitle = `E2E Profile ${Date.now()}`;

	const hostContext = await browser.newContext();
	const hostPage = await hostContext.newPage();
	await register(hostPage, "Profile Host");
	await updateProfile(hostPage, {
		displayName: "Profile Host Public",
		username: hostUsername,
		bio: "Hosts structured policy debates.",
	});

	await hostPage.getByRole("link", { name: "View public profile" }).click();
	await expect(hostPage).toHaveURL(new RegExp(`/users/${hostUsername}$`));
	await expect(hostPage.getByTestId("public-profile-name")).toHaveText("Profile Host Public");
	await expect(hostPage.getByTestId("profile-stat-hosted")).toHaveText("0");

	const roomUrl = await publishRoom(hostPage, roomTitle);

	const proContext = await browser.newContext();
	const proPage = await proContext.newPage();
	await register(proPage, "Profile Pro");
	await updateProfile(proPage, {
		displayName: "Profile Pro Public",
		username: proUsername,
		bio: "Argues about civic participation.",
	});
	await proPage.goto(roomUrl);
	await proPage.getByRole("button", { name: "Join as participant" }).click();
	await expect(proPage.getByRole("button", { name: "Leave debate" })).toBeVisible();

	const contraContext = await browser.newContext();
	const contraPage = await contraContext.newPage();
	await register(contraPage, "Profile Contra");
	await contraPage.goto(roomUrl);
	await contraPage.getByRole("button", { name: "Join as participant" }).click();
	await expect(contraPage.getByRole("button", { name: "Leave debate" })).toBeVisible();

	await hostPage.reload();
	await hostPage.getByRole("button", { name: "Auto-assign teams" }).click();
	await hostPage.getByRole("button", { name: "Finalize teams" }).click();
	await hostPage.getByRole("button", { name: "Start debate" }).click();

	await proPage.goto(roomUrl);
	await proPage.getByLabel("Your argument").fill(PRO_ARGUMENT);
	await proPage.getByRole("button", { name: "Submit argument" }).click();
	await expect(proPage.getByText("Your argument", { exact: true }).first()).toBeVisible();

	await contraPage.goto(roomUrl);
	await contraPage.getByLabel("Your argument").fill(PRO_ARGUMENT);
	await contraPage.getByRole("button", { name: "Submit argument" }).click();
	await expect(contraPage.getByText("Your argument", { exact: true }).first()).toBeVisible();

	await hostPage.reload();
	await hostPage.getByRole("button", { name: "Start voting" }).click();
	await expect(hostPage.getByText("Voting open", { exact: true })).toBeVisible();
	await hostPage.reload();
	await hostPage.getByRole("button", { name: "Close voting" }).click();
	await expect(hostPage.getByText("Closed", { exact: true })).toBeVisible();

	const anonymousContext = await browser.newContext();
	const anonymousPage = await anonymousContext.newPage();

	await anonymousPage.goto(`/users/${hostUsername}`);
	await expect(anonymousPage.getByTestId("public-profile-name")).toHaveText("Profile Host Public");
	await expect(anonymousPage.getByText("Hosts structured policy debates.")).toBeVisible();
	await expect(anonymousPage.getByTestId("profile-stat-hosted")).toHaveText("1");
	await expect(anonymousPage.getByText(roomTitle).first()).toBeVisible();

	await anonymousPage.goto(`/users/${proUsername}`);
	await expect(anonymousPage.getByTestId("public-profile-name")).toHaveText("Profile Pro Public");
	await expect(anonymousPage.getByText("Argues about civic participation.")).toBeVisible();
	await expect(anonymousPage.getByTestId("profile-stat-hosted")).toHaveText("0");
	await expect(anonymousPage.getByTestId("profile-stat-joined")).toHaveText("1");
	await expect(anonymousPage.getByTestId("profile-stat-arguments")).toHaveText("1");
	await expect(anonymousPage.getByTestId("profile-joined-room").first()).toContainText(roomTitle);
	await expect(anonymousPage.getByTestId("profile-joined-room").first()).toContainText(
		/PRO|CONTRA/,
	);
	await expect(anonymousPage.getByTestId("profile-argument").first()).toContainText(PRO_ARGUMENT);
	await expect(anonymousPage.getByTestId("profile-argument").first()).toContainText(roomTitle);

	await anonymousPage.goto(roomUrl);
	await anonymousPage.getByRole("link", { name: "Profile Host Public" }).first().click();
	await expect(anonymousPage).toHaveURL(new RegExp(`/users/${hostUsername}$`));
	await expect(anonymousPage.getByTestId("public-profile-name")).toHaveText("Profile Host Public");

	await anonymousPage.goto("/users/missing_profile_user");
	await expect(anonymousPage.getByText("Profile unavailable", { exact: true })).toBeVisible();
	await expect(anonymousPage.getByText("Profile not found", { exact: true })).toBeVisible();

	await hostContext.close();
	await proContext.close();
	await contraContext.close();
	await anonymousContext.close();
});

test("loads more hosted debates on a public profile", async ({ browser }) => {
	const suffix = `${Date.now()}`.slice(-8);
	const username = `paged_host_${suffix}`;
	const context = await browser.newContext();
	const page = await context.newPage();
	const email = await register(page, "Paged Host");
	await updateProfile(page, {
		displayName: "Paged Host Public",
		username,
		bio: "Hosts many public debates.",
	});

	const db = new Client({ connectionString: databaseUrl });
	await db.connect();
	try {
		const userResult = await db.query<{ readonly id: string }>(
			"select id from users where email = $1",
			[email],
		);
		const userId = userResult.rows[0]?.id;
		if (!userId) {
			throw new Error("Registered user was not found");
		}

		for (let index = 0; index < 7; index += 1) {
			await db.query(
				`insert into debate_rooms
					(id, host_id, title, motion, status, team_size, round_count,
					 submission_duration_minutes, voting_duration_minutes, spectator_voting_enabled,
					 published_at, created_at, updated_at)
				 values ($1, $2, $3, $4, 'PUBLISHED', 1, 1, 30, 30, true, $5, $5, $5)`,
				[
					crypto.randomUUID(),
					userId,
					`Paged Room ${index + 1} ${suffix}`,
					"This house would test public profile pagination",
					new Date(Date.now() - index * 1000),
				],
			);
		}
	} finally {
		await db.end();
	}

	await page.goto(`/users/${username}`);
	const hostedCard = page.locator('[data-slot="card"]').filter({ hasText: "Hosted debates" });
	await expect(page.getByTestId("profile-hosted-room")).toHaveCount(6);
	await hostedCard.getByRole("button", { name: "Load more" }).click();
	await expect(page.getByTestId("profile-hosted-room")).toHaveCount(7);
	await expect(hostedCard.getByRole("button", { name: "Load more" })).toHaveCount(0);

	await context.close();
});
