import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";

import { Modal } from "./Modal.js";

it("给共享弹窗和关闭按钮提供可访问名称", () => {
  const html = renderToStaticMarkup(
    createElement(Modal, {
      title: "编辑账单",
      children: createElement("input"),
      onClose: () => undefined,
      onConfirm: () => Promise.resolve(),
    }),
  );
  expect(html).toContain('role="dialog"');
  expect(html).toContain('aria-modal="true"');
  const titleId = /aria-labelledby="([^"]+)"/.exec(html)?.[1];
  expect(titleId).toBeTruthy();
  expect(html).toContain(`id="${titleId}">编辑账单</h3>`);
  expect(html).toContain('aria-label="关闭弹窗"');
});
