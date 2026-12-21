import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';
import mongoose from 'mongoose';
import { Evaluation } from '../src/models/Evaluation';
import { Periode } from '../src/models/Periode';
import { evaluationService } from '../src/services/evaluationService';
import { periodeService } from '../src/services/periodeService';

const id = '507f1f77bcf86cd799439001';
const now = new Date();
afterEach(() => mock.restoreAll());
function transaction() {
  mock.method(mongoose.connection, 'transaction', async (work: any) => work({}));
}

test('évaluation déjà notée : la désactivation est versionnée et le type reste fixe', async () => {
  transaction();
  const record = {
    _id: id,
    nom: 'Devoir 1',
    nomNormalise: 'devoir 1',
    abreviation: 'D1',
    type: 'devoir',
    coefficient: 2,
    obligatoire: true,
    isActive: true,
    __v: 3,
    periodeId: null,
    niveauScolaireId: null,
    isDeleted: false,
    createdAt: now,
    updatedAt: now,
    set(values: any) {
      Object.assign(this, values);
    },
    increment() {
      this.__v++;
    },
    async save() {
      return this;
    },
  };
  mock.method(evaluationService, 'getById', async () => ({
    ...record,
    id,
    periodeId: undefined,
    niveauScolaireId: undefined,
  }));
  mock.method(Evaluation, 'findOne', () => ({ session: async () => record }));
  mock.method(Evaluation, 'find', () => ({
    select: () => ({ session: async () => [] }),
  }));
  const result = await evaluationService.setActive(id, { isActive: false, version: 3 });
  assert.equal(result.isActive, false);
  assert.equal(result.version, 4);
  assert.equal(result.coefficient, 2);
  assert.equal(result.type, 'devoir');
  await assert.rejects(
    evaluationService.setActive(id, { isActive: true, version: 3 }),
    /modifiée ailleurs/,
  );
  const restored = await evaluationService.setActive(id, { isActive: true, version: 4 });
  assert.equal(restored.isActive, true);
  assert.equal(restored.version, 5);
});

test('période utilisée : statut réversible sans modification des dates ou des coefficients', async () => {
  transaction();
  const record = {
    _id: id,
    nom: 'Trimestre 1',
    ordre: 1,
    coefficient: 1,
    niveauScolaireId: null,
    isActive: true,
    __v: 0,
    isDeleted: false,
    createdAt: now,
    updatedAt: now,
    dateDebut: undefined,
    dateFin: undefined,
    set(values: any) {
      Object.assign(this, values);
    },
    increment() {
      this.__v++;
    },
    async save() {
      return this;
    },
  };
  mock.method(periodeService, 'getById', async () => ({
    ...record,
    id,
    niveauScolaireId: undefined,
  }));
  mock.method(Periode, 'findOne', () => ({ session: async () => record }));
  mock.method(Periode, 'exists', () => ({ session: async () => null }));
  const previous = Object.getOwnPropertyDescriptor(mongoose.connection, 'db');
  Object.defineProperty(mongoose.connection, 'db', {
    configurable: true,
    value: {
      collection: () => ({ findOne: async () => ({ _id: 'existing-bulletin' }) }),
    },
  });
  try {
    const result = await periodeService.setActive(id, { isActive: false, version: 0 });
    assert.equal(result.isActive, false);
    assert.equal(result.coefficient, 1);
    assert.equal(result.ordre, 1);
    assert.equal(result.version, 1);
    assert.equal(
      (await periodeService.setActive(id, { isActive: true, version: 1 })).isActive,
      true,
    );
  } finally {
    if (previous) Object.defineProperty(mongoose.connection, 'db', previous);
    else delete (mongoose.connection as any).db;
  }
});

test('activation : un statut non booléen ou une version manquante est refusé', async () => {
  await assert.rejects(
    evaluationService.setActive(id, { isActive: 'false', version: 0 }),
  );
  await assert.rejects(periodeService.setActive(id, { isActive: false }));
});
