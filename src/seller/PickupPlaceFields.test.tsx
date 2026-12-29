import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithProviders } from "../test/renderWithProviders";
import { NEW_PICKUP_PLACE, PickupPlaceFields } from "./PickupPlaceFields";

describe("a pickup point's fields", () => {
  it("names its opening days, also when the pickup point's own name has spaces", () => {
    renderWithProviders(<PickupPlaceFields place={NEW_PICKUP_PLACE} onChange={vi.fn()} disabled={false} name="Shop in the old town" />);
    expect(screen.getByRole("group", { name: "Open on" })).toBeInTheDocument();
  });
});
