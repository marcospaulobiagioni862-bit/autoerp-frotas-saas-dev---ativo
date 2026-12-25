import { strict as assert } from 'node:assert';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { DriverFormModal } from '../DriverFormModal';
import { AttachmentClient } from '../../../api/attachmentClient';
import { DriverHealthClient } from '../../../api/driverHealthClient';
import { AuthContext, type AuthContextValue } from '../../../hooks/useAuth';
import { PROFILE_PHOTO_DOCUMENT_TYPE } from '../DriverProfilePhoto';
import { DriverStatus } from '../../../types/enums';
import type { Driver } from '../../../types/entities';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
if (typeof (globalThis as any).document === 'undefined') {
  (globalThis as any).document = {
    body: { style: {} },
    documentElement: { style: {} },
    querySelector: () => null,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
}
if (typeof (globalThis as any).window === 'undefined') {
  (globalThis as any).window = {
    addEventListener: () => {},
    removeEventListener: () => {},
    localStorage: {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
    },
  };
}

const mockAuthValue: AuthContextValue = {
  user: {
    id: 'user-test',
    userId: 'user-test',
    name: 'Tester',
    role: 'ADMIN',
    active: true,
    companyId: 'company-test',
    permissions: [],
  },
  authMode: 'development-mock',
  logout: async () => {},
};

function renderModal(props: React.ComponentProps<typeof DriverFormModal>) {
  return React.createElement(
    AuthContext.Provider,
    { value: mockAuthValue },
    React.createElement(DriverFormModal, props),
  );
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeDriver(id: string, fullName: string): Driver {
  return {
    id,
    fullName,
    cpf: id === 'driver-a' ? '11111111111' : '22222222222',
    phone: '11999990001',
    status: DriverStatus.ACTIVE,
  } as Driver;
}

async function flushMicrotasks(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function run(): Promise<void> {
  const originalList = AttachmentClient.list;
  const originalContent = AttachmentClient.content;
  const originalHealthGet = DriverHealthClient.get;
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  const listDeferreds = new Map<string, Deferred<any[]>>();
  const contentDeferreds = new Map<string, Deferred<Blob>>();
  const healthDeferreds = new Map<string, Deferred<any>>();
  const createdUrls: string[] = [];

  (AttachmentClient as any).list = (params: { entityType: string; entityId: string }) => {
    const d = createDeferred<any[]>();
    listDeferreds.set(params.entityId, d);
    return d.promise;
  };
  (AttachmentClient as any).content = (attachmentId: string) => {
    const d = createDeferred<Blob>();
    contentDeferreds.set(attachmentId, d);
    return d.promise;
  };
  (DriverHealthClient as any).get = (driverId: string) => {
    const d = createDeferred<any>();
    healthDeferreds.set(driverId, d);
    return d.promise;
  };
  (URL as any).createObjectURL = (blob: any) => {
    const url = `blob:mock-${blob?.__tag ?? createdUrls.length}`;
    createdUrls.push(url);
    return url;
  };
  (URL as any).revokeObjectURL = () => {};

  let renderer: TestRenderer.ReactTestRenderer | null = null;
  try {
    const driverA = makeDriver('driver-a', 'Motorista A');
    const driverB = makeDriver('driver-b', 'Motorista B');

    // 1. Abre o modal no Motorista A (cargas assíncronas ficam pendentes)
    await act(async () => {
      renderer = TestRenderer.create(
        renderModal({
          isOpen: true,
          driverToEdit: driverA,
          onClose: () => {},
          onSuccess: () => {},
        }),
      );
    });

    assert.ok(listDeferreds.has('driver-a'), 'AttachmentClient.list deve ter sido disparado para driver-a');
    assert.ok(healthDeferreds.has('driver-a'), 'DriverHealthClient.get deve ter sido disparado para driver-a');

    // 2. Fecha e reabre rapidamente no Motorista B antes das respostas de A chegarem
    await act(async () => {
      renderer!.update(
        renderModal({
          isOpen: false,
          driverToEdit: driverA,
          onClose: () => {},
          onSuccess: () => {},
        }),
      );
    });
    await act(async () => {
      renderer!.update(
        renderModal({
          isOpen: true,
          driverToEdit: driverB,
          onClose: () => {},
          onSuccess: () => {},
        }),
      );
    });

    assert.ok(listDeferreds.has('driver-b'), 'AttachmentClient.list deve ter sido disparado para driver-b');
    assert.ok(healthDeferreds.has('driver-b'), 'DriverHealthClient.get deve ter sido disparado para driver-b');

    // 3. Respostas do Motorista B chegam primeiro
    listDeferreds.get('driver-b')!.resolve([
      {
        id: 'att-photo-b',
        isArchived: false,
        documentType: PROFILE_PHOTO_DOCUMENT_TYPE,
        createdAt: '2026-12-19T10:00:00.000Z',
      },
    ]);
    await flushMicrotasks();
    assert.ok(contentDeferreds.has('att-photo-b'), 'AttachmentClient.content deve ter sido disparado para att-photo-b');
    contentDeferreds.get('att-photo-b')!.resolve({ __tag: 'photo-b' } as unknown as Blob);
    healthDeferreds.get('driver-b')!.resolve({
      bloodType: 'O+',
      allergies: 'Alergia B',
      emergencyContactName: 'Contato B',
    });
    await flushMicrotasks();

    // 4. Respostas ATRASADAS do Motorista A chegam depois
    listDeferreds.get('driver-a')!.resolve([
      {
        id: 'att-photo-a',
        isArchived: false,
        documentType: PROFILE_PHOTO_DOCUMENT_TYPE,
        createdAt: '2026-12-19T09:00:00.000Z',
      },
    ]);
    healthDeferreds.get('driver-a')!.resolve({
      bloodType: 'AB-',
      allergies: 'Penicilina A',
      emergencyContactName: 'Contato A',
    });
    await flushMicrotasks();

    // Se AttachmentClient.content('att-photo-a') chegou a ser chamado (não deveria), resolve também
    if (contentDeferreds.has('att-photo-a')) {
      contentDeferreds.get('att-photo-a')!.resolve({ __tag: 'photo-a' } as unknown as Blob);
      await flushMicrotasks();
    }

    const root = renderer!.root;
    const inputs = root.findAllByType('input');
    const values = inputs.map((i) => i.props.value).filter((v) => typeof v === 'string');
    const imgs = root.findAllByType('img');
    const imgSrcs = imgs.map((img) => img.props.src);

    assert.ok(
      values.includes('Alergia B') && !values.includes('Penicilina A'),
      'STALE_HEALTH_MUST_NOT_OVERWRITE_NEW_DRIVER: dados de saude atrasados do motorista A nao podem sobrescrever o motorista B',
    );
    assert.ok(
      values.includes('Contato B') && !values.includes('Contato A'),
      'STALE_HEALTH_EMERGENCY_MUST_NOT_OVERWRITE_NEW_DRIVER: contato de emergencia atrasado do motorista A nao pode sobrescrever o motorista B',
    );
    assert.ok(
      imgSrcs.includes('blob:mock-photo-b') && !imgSrcs.includes('blob:mock-photo-a'),
      'STALE_PHOTO_MUST_NOT_OVERWRITE_NEW_DRIVER: foto atrasada do motorista A nao pode sobrescrever a foto do motorista B',
    );

    // 5. Cenário adicional: foto content() em voo quando o modal fecha não deve criar ObjectURL tardio
    const driverC = makeDriver('driver-c', 'Motorista C');
    await act(async () => {
      renderer!.update(
        renderModal({
          isOpen: true,
          driverToEdit: driverC,
          onClose: () => {},
          onSuccess: () => {},
        }),
      );
    });
    listDeferreds.get('driver-c')!.resolve([
      {
        id: 'att-photo-c',
        isArchived: false,
        documentType: PROFILE_PHOTO_DOCUMENT_TYPE,
        createdAt: '2026-12-19T11:00:00.000Z',
      },
    ]);
    await flushMicrotasks();
    assert.ok(contentDeferreds.has('att-photo-c'), 'AttachmentClient.content deve ter sido disparado para att-photo-c');

    // Fecha o modal com content('att-photo-c') ainda em voo
    await act(async () => {
      renderer!.update(
        renderModal({
          isOpen: false,
          driverToEdit: driverC,
          onClose: () => {},
          onSuccess: () => {},
        }),
      );
    });
    const urlsBeforeLateC = createdUrls.length;
    contentDeferreds.get('att-photo-c')!.resolve({ __tag: 'photo-c' } as unknown as Blob);
    await flushMicrotasks();

    assert.equal(
      createdUrls.length,
      urlsBeforeLateC,
      'STALE_CONTENT_AFTER_CLOSE_MUST_BE_IGNORED: blob de foto chegado apos fechar o modal nao deve criar ObjectURL nem atualizar estado',
    );

    console.log('DriverFormModal async race cancellation guard regression PASS (PH-093)');
  } finally {
    if (renderer) {
      await act(async () => {
        renderer!.unmount();
      });
    }
    (AttachmentClient as any).list = originalList;
    (AttachmentClient as any).content = originalContent;
    (DriverHealthClient as any).get = originalHealthGet;
    (URL as any).createObjectURL = originalCreateObjectURL;
    (URL as any).revokeObjectURL = originalRevokeObjectURL;
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
