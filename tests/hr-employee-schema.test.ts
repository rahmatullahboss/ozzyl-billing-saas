import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  hrEmployeeCreateInputSchema,
  hrEmployeeMasterRecordSchema,
  hrEmployeeUpdateInputSchema,
  parseHrEmployeeCreateInput,
  parseHrEmployeeMasterRecord,
  parseHrEmployeeUpdateInput,
} from '../src/hr/employee-schema.js';

const shopId = '11111111-1111-4111-8111-111111111111';
const userId = '22222222-2222-4222-8222-222222222222';
const employeeId = '33333333-3333-4333-8333-333333333333';

const validCreate = {
  shopId,
  name: '  Rahim Uddin  ',
  phone: ' +8801712345678 ',
  roleTitle: ' Cashier ',
  department: ' Sales ',
  joinDate: '2026-12-01',
  status: 'active' as const,
};

test('HR employee create schema accepts valid required fields and trims text', () => {
  const parsed = parseHrEmployeeCreateInput(validCreate);
  assert.deepEqual(parsed, {
    shopId,
    name: 'Rahim Uddin',
    phone: '+8801712345678',
    roleTitle: 'Cashier',
    department: 'Sales',
    joinDate: '2026-12-01',
    status: 'active',
  });
});

test('HR employee create schema accepts optional userId and integer minor base salary', () => {
  const parsed = hrEmployeeCreateInputSchema.parse({
    ...validCreate,
    userId,
    baseSalaryMinor: 3500000,
    status: 'inactive',
  });
  assert.equal(parsed.userId, userId);
  assert.equal(parsed.baseSalaryMinor, 3500000);
  assert.equal(parsed.status, 'inactive');
});

test('HR employee create schema rejects missing required fields and fabricated defaults', () => {
  const missingStatus = {...validCreate} as Record<string, unknown>;
  delete missingStatus.status;
  assert.equal(hrEmployeeCreateInputSchema.safeParse(missingStatus).success, false);

  const missingName = {...validCreate} as Record<string, unknown>;
  delete missingName.name;
  assert.equal(hrEmployeeCreateInputSchema.safeParse(missingName).success, false);

  const missingPhone = {...validCreate} as Record<string, unknown>;
  delete missingPhone.phone;
  assert.equal(hrEmployeeCreateInputSchema.safeParse(missingPhone).success, false);
});

test('HR employee create schema rejects invalid field values', () => {
  assert.equal(hrEmployeeCreateInputSchema.safeParse({...validCreate, shopId: 'not-uuid'}).success, false);
  assert.equal(hrEmployeeCreateInputSchema.safeParse({...validCreate, userId: 'not-uuid'}).success, false);
  assert.equal(hrEmployeeCreateInputSchema.safeParse({...validCreate, name: ''}).success, false);
  assert.equal(hrEmployeeCreateInputSchema.safeParse({...validCreate, phone: 'abc'}).success, false);
  assert.equal(hrEmployeeCreateInputSchema.safeParse({...validCreate, roleTitle: '   '}).success, false);
  assert.equal(hrEmployeeCreateInputSchema.safeParse({...validCreate, department: ''}).success, false);
  assert.equal(hrEmployeeCreateInputSchema.safeParse({...validCreate, joinDate: '2026-02-30'}).success, false);
  assert.equal(hrEmployeeCreateInputSchema.safeParse({...validCreate, joinDate: '01-12-2026'}).success, false);
  assert.equal(hrEmployeeCreateInputSchema.safeParse({...validCreate, status: 'ACTIVE'}).success, false);
  assert.equal(hrEmployeeCreateInputSchema.safeParse({...validCreate, baseSalaryMinor: -1}).success, false);
  assert.equal(hrEmployeeCreateInputSchema.safeParse({...validCreate, baseSalaryMinor: 100.5}).success, false);
  assert.equal(hrEmployeeCreateInputSchema.safeParse({...validCreate, baseSalaryMinor: Number.MAX_SAFE_INTEGER + 1}).success, false);
});

test('HR employee schema is strict and rejects unknown keys', () => {
  assert.equal(hrEmployeeCreateInputSchema.safeParse({...validCreate, salary: 1000}).success, false);
  assert.equal(hrEmployeeMasterRecordSchema.safeParse({
    id: employeeId,
    ...validCreate,
    unexpected: true,
  }).success, false);
});

test('HR employee master record schema requires id and shop identity', () => {
  const parsed = parseHrEmployeeMasterRecord({
    id: employeeId,
    ...validCreate,
    userId,
    baseSalaryMinor: 0,
  });
  assert.equal(parsed.id, employeeId);
  assert.equal(parsed.shopId, shopId);
  assert.equal(parsed.userId, userId);
  assert.equal(parsed.baseSalaryMinor, 0);

  assert.equal(hrEmployeeMasterRecordSchema.safeParse({...validCreate}).success, false);
});

test('HR employee update schema allows partial changes and explicit nulling', () => {
  const parsed = parseHrEmployeeUpdateInput({
    userId: null,
    baseSalaryMinor: null,
    status: 'inactive',
    phone: '01700000000',
  });
  assert.deepEqual(parsed, {
    userId: null,
    baseSalaryMinor: null,
    status: 'inactive',
    phone: '01700000000',
  });
});

test('HR employee update schema rejects empty updates and invalid values', () => {
  assert.equal(hrEmployeeUpdateInputSchema.safeParse({}).success, false);
  assert.equal(hrEmployeeUpdateInputSchema.safeParse({name: ''}).success, false);
  assert.equal(hrEmployeeUpdateInputSchema.safeParse({status: 'paused'}).success, false);
  assert.equal(hrEmployeeUpdateInputSchema.safeParse({joinDate: '2026-2-1'}).success, false);
  assert.equal(hrEmployeeUpdateInputSchema.safeParse({baseSalaryMinor: -100}).success, false);
});
