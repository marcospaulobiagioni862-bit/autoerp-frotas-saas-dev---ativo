import assert from 'node:assert/strict';
import React from 'react';
import TestRenderer from 'react-test-renderer';
import { FleetManagement } from '../FleetManagement';
import { AuthContext } from '../../../hooks/useAuth';
import { VehicleClient } from '../../../api/vehicleClient';
import type { Vehicle } from '../../../types/entities';
import {
  VehicleFinancialRestriction,
  VehicleOwnerType,
  VehiclePossessionType,
  VehicleSneCoverageStatus,
  VehicleStatus,
} from '../../../types/enums';
import { VEHICLE_OWNER_TYPE_LABELS } from '../vehicleOwnershipPresentation';

const { act } = TestRenderer;

function collectText(node: unknown): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(collectText).join(' ');
  if (node && typeof node === 'object') {
    const record = node as { children?: unknown };
    if (record.children) return collectText(record.children);
  }
  return '';
}

function makeVehicle(overrides: Partial<Vehicle> & Pick<Vehicle, 'id' | 'plate' | 'ownerType'>): Vehicle {
  return {
    id: overrides.id,
    companyId: 'company-fleet-ui',
    brand: 'VW',
    model: 'Gol',
    yearFabrication: 2023,
    yearModel: 2024,
    color: 'Branco',
    renavam: '12345678901',
    chassis: '9BWAG45U6PT063001',
    fuelType: 'Flex',
    category: 'Hatch / Sedan Compacto',
    currentKm: 12000,
    acquisitionValue: 50000,
    currentValue: 48000,
    rentalValueBase: 800,
    status: VehicleStatus.AVAILABLE,
    isArchived: false,
    possessionType: VehiclePossessionType.PROPRIO,
    financialRestriction: VehicleFinancialRestriction.NONE,
    sneCoverageStatus: VehicleSneCoverageStatus.COBERTO_CNPJ,
    createdAt: '2026-10-08T00:00:00.000Z',
    updatedAt: '2026-10-08T00:00:00.000Z',
    ...overrides,
  };
}

export async function runFleetOwnershipFilterAndBadgesRegression(): Promise<void> {
  const prevActEnv = (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT;
  const prevWindow = (globalThis as Record<string, unknown>).window;
  const prevDocument = (globalThis as Record<string, unknown>).document;
  const prevList = VehicleClient.list;
  const prevListArchived = VehicleClient.listArchived;

  const sampleVehicles: Vehicle[] = [
    makeVehicle({
      id: 'veh-company',
      plate: 'ERE9I71',
      ownerType: VehicleOwnerType.COMPANY,
      ownerName: 'TRIFLEX ASSISTENCIA TECNICA DE MAQUINAS',
      possessionType: VehiclePossessionType.PROPRIO,
      sneCoverageStatus: VehicleSneCoverageStatus.COBERTO_CNPJ,
    }),
    makeVehicle({
      id: 'veh-leasing',
      plate: 'EJJ2B56',
      ownerType: VehicleOwnerType.FINANCED_LEASING,
      ownerName: 'BANCO BRADESCO FINANCIAMENTOS SA',
      possessionType: VehiclePossessionType.FINANCIAMENTO_LEASING,
      financialRestriction: VehicleFinancialRestriction.ARRENDAMENTO_MERCANTIL,
      sneCoverageStatus: VehicleSneCoverageStatus.DESCOBERTO_BANCO_LEASING,
    }),
    makeVehicle({
      id: 'veh-partner',
      plate: 'TIO3C61',
      ownerType: VehicleOwnerType.PARTNER,
      ownerName: 'MARCOS PAULO BIAGIONI ROCHA',
      possessionType: VehiclePossessionType.CESSAO_SOCIO,
      sneCoverageStatus: VehicleSneCoverageStatus.PENDENTE_CPF_TITULAR,
    }),
    makeVehicle({
      id: 'veh-third-party',
      plate: 'PXE6A13',
      ownerType: VehicleOwnerType.THIRD_PARTY,
      ownerName: 'MARIZETE TERCEIRO',
      possessionType: VehiclePossessionType.SUBLOCACAO_TERCEIRO,
      sneCoverageStatus: VehicleSneCoverageStatus.DESCOBERTO_TERCEIRO,
    }),
  ];

  let tree: TestRenderer.ReactTestRenderer | undefined;

  try {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    (globalThis as Record<string, unknown>).window = { addEventListener() {}, removeEventListener() {}, confirm: () => true };
    (globalThis as Record<string, unknown>).document = { body: { style: {} }, documentElement: { style: {} }, querySelector: () => null };

    VehicleClient.list = async () => sampleVehicles;
    VehicleClient.listArchived = async () => [];

    const authValue = {
      user: {
        id: 'usr-admin',
        userId: 'usr-admin',
        companyId: 'company-fleet-ui',
        name: 'Admin',
        role: 'ADMIN',
        active: true,
        permissions: ['*'],
      },
      authMode: 'server-session',
      logout: async () => {},
    } as unknown as React.ContextType<typeof AuthContext>;

    await act(async () => {
      tree = TestRenderer.create(
        <AuthContext.Provider value={authValue}>
          <FleetManagement />
        </AuthContext.Provider>,
      );
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    assert.ok(tree, 'FleetManagement deve montar na árvore de teste');
    const initialText = collectText(tree.toJSON());

    // (a) Nenhum veículo com VehicleOwnerType válido pode cair em "Titularidade n/d"
    assert.equal(
      initialText.includes('Titularidade n/d'),
      false,
      'Badge de titularidade não pode exibir "Titularidade n/d" para tipos válidos',
    );
    for (const v of sampleVehicles) {
      assert.equal(initialText.includes(v.plate), true, `Veículo ${v.plate} deve aparecer na listagem inicial`);
      assert.equal(
        initialText.includes(VEHICLE_OWNER_TYPE_LABELS[v.ownerType!]),
        true,
        `Badge deve exibir rótulo canônico para ${v.ownerType}`,
      );
    }

    // (b) Filtro por titularidade deve usar os valores de VehicleOwnerType e filtrar corretamente
    const ownershipSelect = tree.root.find(
      (node) => node.type === 'select' && node.props['aria-label'] === 'Filtrar por titularidade',
    );
    const optionValues = ownershipSelect.findAllByType('option').map((opt) => String(opt.props.value));
    assert.deepEqual(
      optionValues,
      [
        'ALL',
        VehicleOwnerType.COMPANY,
        VehicleOwnerType.FINANCED_LEASING,
        VehicleOwnerType.PARTNER,
        VehicleOwnerType.THIRD_PARTY,
      ],
      'Opções do filtro de titularidade devem usar exatamente os valores do enum VehicleOwnerType',
    );

    const cases: Array<{ filterValue: VehicleOwnerType; expectedPlate: string }> = [
      { filterValue: VehicleOwnerType.FINANCED_LEASING, expectedPlate: 'EJJ2B56' },
      { filterValue: VehicleOwnerType.COMPANY, expectedPlate: 'ERE9I71' },
      { filterValue: VehicleOwnerType.PARTNER, expectedPlate: 'TIO3C61' },
      { filterValue: VehicleOwnerType.THIRD_PARTY, expectedPlate: 'PXE6A13' },
    ];

    for (const { filterValue, expectedPlate } of cases) {
      await act(async () => {
        ownershipSelect.props.onChange({ target: { value: filterValue } });
      });
      const filteredText = collectText(tree.toJSON());
      assert.equal(
        filteredText.includes(expectedPlate),
        true,
        `Filtro ${filterValue} deve exibir o veículo ${expectedPlate}`,
      );
      for (const other of sampleVehicles.filter((v) => v.plate !== expectedPlate)) {
        assert.equal(
          filteredText.includes(other.plate),
          false,
          `Filtro ${filterValue} não deve exibir veículo ${other.plate}`,
        );
      }
      assert.equal(
        filteredText.includes('Nenhum veículo encontrado'),
        false,
        `Filtro ${filterValue} deve retornar 1 veículo, não 0`,
      );
    }

    // Volta para ALL e confirma todos visíveis
    await act(async () => {
      ownershipSelect.props.onChange({ target: { value: 'ALL' } });
    });
    const resetText = collectText(tree.toJSON());
    for (const v of sampleVehicles) {
      assert.equal(resetText.includes(v.plate), true, `Filtro ALL deve voltar a exibir ${v.plate}`);
    }

    console.log('FleetManagement ownership filter and badges regression: PASS');
  } finally {
    if (tree) {
      await act(async () => {
        tree!.unmount();
      });
    }
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = prevActEnv;
    (globalThis as Record<string, unknown>).window = prevWindow;
    (globalThis as Record<string, unknown>).document = prevDocument;
    VehicleClient.list = prevList;
    VehicleClient.listArchived = prevListArchived;
  }
}

if (process.argv[1]?.endsWith('fleetOwnershipFilterAndBadgesRegression.tsx')) {
  runFleetOwnershipFilterAndBadgesRegression().catch((err) => {
    console.error('FLEET OWNERSHIP UI REGRESSION FAILED:', err);
    process.exit(1);
  });
}
