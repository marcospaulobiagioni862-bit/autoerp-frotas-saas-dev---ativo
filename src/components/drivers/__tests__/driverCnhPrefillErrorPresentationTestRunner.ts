import assert from 'node:assert/strict';
import React from 'react';
import TestRenderer from 'react-test-renderer';
import { AttachmentApiError, AttachmentClient } from '../../../api/attachmentClient';
import { DocumentAiClient } from '../../../api/documentAiClient';
import { DriverCnhPrefillButton } from '../DriverCnhPrefillButton';

const { act } = TestRenderer;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const originalAttachmentList = AttachmentClient.list;
const originalDocumentAiList = DocumentAiClient.list;
const originalConsoleError = console.error;

function renderedText(tree: TestRenderer.ReactTestInstance): string {
  return tree.findAllByType('span').map((node) => node.children.join('')).join(' ');
}

async function clickApply(tree: TestRenderer.ReactTestInstance): Promise<void> {
  const button = tree.findByType('button');
  await act(async () => { button.props.onClick(); });
}

try {
  console.error = () => undefined;
  DocumentAiClient.list = async () => [];
  AttachmentClient.list = async () => { throw new AttachmentApiError(422, 'Informe uma CNH válida.', true); };
  let tree!: TestRenderer.ReactTestRenderer;
  await act(async () => { tree = TestRenderer.create(React.createElement(DriverCnhPrefillButton, { driverId: 'driver-1', onApply: () => undefined })); });
  await clickApply(tree.root);
  assert.match(renderedText(tree.root), /Informe uma CNH válida\./, 'business error must remain visible in the rendered interface');
  tree.unmount();

  AttachmentClient.list = async () => { throw new Error('Invalid approved CNH draft payload'); };
  await act(async () => { tree = TestRenderer.create(React.createElement(DriverCnhPrefillButton, { driverId: 'driver-1', onApply: () => undefined })); });
  await clickApply(tree.root);
  const technicalFailureText = renderedText(tree.root);
  assert.match(technicalFailureText, /Não foi possível carregar a CNH aprovada\./, 'technical error must render the existing friendly fallback');
  assert.doesNotMatch(technicalFailureText, /Invalid approved CNH draft payload/, 'technical error must not be rendered');
  tree.unmount();
  console.log('Driver CNH error presentation UI regression: PASS (business and technical paths)');
} finally {
  AttachmentClient.list = originalAttachmentList;
  DocumentAiClient.list = originalDocumentAiList;
  console.error = originalConsoleError;
}
