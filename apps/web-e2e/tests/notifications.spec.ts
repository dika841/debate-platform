import { expect, test, type Page } from "@playwright/test";

const register = async (page: Page, displayName: string): Promise<string> => {
	const email = `notifications-${Date.now()}-${Math.random().toString(16).slice(2)}@example.com`;

	await page.goto("/register");
	await page.getByLabel("Display name").fill(displayName);
	await page.getByLabel("Email").fill(email);
	await page.getByLabel("Password", { exact: true }).fill("Password123!");
	await page.getByLabel("Confirm password").fill("Password123!");
	await page.getByRole("button", { name: "Create account" }).click();
	await expect(page).toHaveURL(/\/profile$/);

	return email;
};

test("saves notification email digest preferences", async ({ page }) => {
	await register(page, "Notification Tester");
	await page.goto("/notifications");

	await expect(page.getByRole("heading", { name: "Notifications", exact: true })).toBeVisible();
	const digestSwitch = page.getByRole("switch", { name: "Email digest" });
	const debateStarted = page.getByRole("checkbox", { name: "Debate started", exact: true });
	await expect(digestSwitch).toBeChecked();
	await expect(debateStarted).toBeChecked();

	await debateStarted.click();
	await expect(debateStarted).not.toBeChecked();
	await digestSwitch.click();
	await expect(digestSwitch).not.toBeChecked();
	await expect(debateStarted).toBeDisabled();

	await page.getByRole("button", { name: "Save preferences" }).click();
	await expect(page.getByText("Email preferences updated.")).toBeVisible();

	await page.reload();
	await expect(page.getByRole("switch", { name: "Email digest" })).not.toBeChecked();
	await expect(
		page.getByRole("checkbox", { name: "Debate started", exact: true }),
	).not.toBeChecked();
	await expect(page.getByRole("checkbox", { name: "Debate started", exact: true })).toBeDisabled();

	await page.getByRole("switch", { name: "Email digest" }).click();
	await page.getByRole("checkbox", { name: "Debate started", exact: true }).click();
	await page.getByRole("button", { name: "Save preferences" }).click();
	await expect(page.getByText("Email preferences updated.")).toBeVisible();

	await page.reload();
	await expect(page.getByRole("switch", { name: "Email digest" })).toBeChecked();
	await expect(page.getByRole("checkbox", { name: "Debate started", exact: true })).toBeChecked();
	await expect(page.getByRole("checkbox", { name: "Debate started", exact: true })).toBeEnabled();
});

test("filters the notification list", async ({ page }) => {
	await register(page, "Notification Filter Tester");
	await page.goto("/notifications");

	const unreadOnly = page.getByRole("button", { name: "Unread only" });
	await unreadOnly.click();
	await expect(unreadOnly).toHaveAttribute("aria-pressed", "true");
	await expect(page.getByText("No notifications match these filters.")).toBeVisible();

	await page.getByRole("combobox", { name: "Filter by type" }).click();
	await page.getByRole("option", { name: "Round results" }).click();
	await expect(page.getByText("No notifications match these filters.")).toBeVisible();

	await unreadOnly.click();
	await expect(unreadOnly).toHaveAttribute("aria-pressed", "false");
	await expect(page.getByText("No notifications match these filters.")).toBeVisible();
});

test("shows an error for an invalid unsubscribe link", async ({ page }) => {
	await page.goto("/unsubscribe?token=invalid-token-1234567890");
	await expect(page.getByText("Unsubscribe from emails", { exact: true })).toBeVisible();
	await page.getByRole("button", { name: "Unsubscribe from email digests" }).click();
	await expect(page.getByRole("alert")).toContainText("This unsubscribe link is invalid");
});

test("shows an incomplete state when the unsubscribe token is missing", async ({ page }) => {
	await page.goto("/unsubscribe");
	await expect(page.getByText("This unsubscribe link is invalid or incomplete.")).toBeVisible();
	await expect(page.getByRole("button", { name: "Unsubscribe from email digests" })).toHaveCount(0);
});
