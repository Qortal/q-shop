import { describe, expect, it } from "vitest";
import { act, fireEvent, screen } from "@testing-library/react";
import localForage from "localforage";
import { renderWithProviders } from "../../test/renderWithProviders";
import ConsentModal, { CONSENT_KEY } from "./ConsentModal";

describe("ConsentModal", () => {
  it("shows the welcome notice once, and records it only when acknowledged", async () => {
    await localForage.removeItem(CONSENT_KEY);
    const first = renderWithProviders(<ConsentModal />);
    const dialog = await screen.findByRole("dialog", { name: "Welcome to Q-Shop" });
    expect(dialog).toHaveTextContent(/cannot be held accountable/);
    expect(await localForage.getItem(CONSENT_KEY)).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "I understand" }));
    });
    expect(await localForage.getItem(CONSENT_KEY)).toBe(true);
    first.unmount();

    renderWithProviders(<ConsentModal />);
    await act(async () => {});
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
