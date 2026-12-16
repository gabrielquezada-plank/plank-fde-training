import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { FileUpload } from "@/components/file-upload";

const status = vi.hoisted(() => ({ pending: false }));
vi.mock("react-dom", async (original) => ({
  ...(await original<typeof import("react-dom")>()),
  useFormStatus: () => status,
}));

const render = () =>
  renderToStaticMarkup(
    <FileUpload
      action={async () => ({})}
      name="document"
      accept=".pdf,image/png,image/jpeg,image/webp"
      icon={<svg />}
      label="File it from a document"
      busyLabel="Reading the document…"
    />,
  );

describe("FileUpload", () => {
  it("renders a hidden file input and the button that opens it", () => {
    status.pending = false;
    const html = render();
    const input = html.match(/<input[^>]*>/)?.[0] ?? "";
    expect(input).toContain('type="file"');
    expect(input).toContain('name="document"');
    expect(input).toContain('accept=".pdf,image/png,image/jpeg,image/webp"');
    expect(input).toContain("hidden");
    expect(html).toContain("File it from a document");
    expect(html).not.toContain('disabled=""');
  });

  it("shows the busy label while the upload runs", () => {
    status.pending = true;
    const html = render();
    expect(html).toContain("Reading the document…");
    expect(html).toContain('disabled=""');
  });

  it("lets the picker choose several files with multiple", () => {
    status.pending = false;
    const one = render().match(/<input[^>]*>/)?.[0] ?? "";
    expect(one).not.toContain("multiple");
    const html = renderToStaticMarkup(
      <FileUpload
        action={async () => ({})}
        name="documents"
        accept=".pdf"
        icon={<svg />}
        label="Upload documents"
        busyLabel="Uploading…"
        multiple
      />,
    );
    const input = html.match(/<input[^>]*>/)?.[0] ?? "";
    expect(input).toContain('multiple=""');
    expect(input).toContain('name="documents"');
  });
});
