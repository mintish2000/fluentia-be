import { UnprocessableEntityException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PaymentStatusEnum } from './payment-status.enum';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { PaypalService } from './paypal.service';

describe.each([
  ['group-1m-winter', 75],
  ['private-30-16-winter', 126],
] as const)('Winter checkout for %s', (planId, amount) => {
  const paypal = new PaypalService(
    new ConfigService({
      paypal: { clientId: 'test', clientSecret: 'test', mode: 'sandbox' },
    }),
  );
  const createForStudent = jest.fn();
  const controller = new PaymentsController(
    { createForStudent } as unknown as PaymentsService,
    paypal,
  );
  const student = { user: { id: 42 } };

  function mockCapture(value: number) {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(Response.json({ access_token: 'token' }))
      .mockResolvedValueOnce(
        Response.json({
          purchase_units: [
            {
              payments: {
                captures: [
                  {
                    id: 'receipt',
                    custom_id: planId,
                    amount: { value: value.toFixed(2), currency_code: 'USD' },
                  },
                ],
              },
            },
          ],
        }),
      );
  }

  afterEach(() => {
    jest.restoreAllMocks();
    createForStudent.mockClear();
  });

  it('should charge the catalogue price and record the offer on capture', async () => {
    const request = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(Response.json({ access_token: 'token' }))
      .mockResolvedValueOnce(Response.json({ id: 'order' }));

    const { orderId } = await controller.createPaypalOrder({ planId });
    expect(JSON.parse(String(request.mock.calls[1][1]?.body))).toMatchObject({
      purchase_units: [
        {
          amount: { value: amount.toFixed(2), currency_code: 'USD' },
          custom_id: planId,
        },
      ],
    });

    mockCapture(amount);
    await controller.capturePaypalOrder(orderId, student);
    expect(createForStudent).toHaveBeenCalledWith(student.user.id, {
      amount,
      currency: 'USD',
      providerReference: 'receipt',
      status: PaymentStatusEnum.paid,
      planKey: planId,
    });
  });

  it('should reject a mismatched capture before recording payment', async () => {
    mockCapture(amount - 1);
    await expect(
      controller.capturePaypalOrder('order', student),
    ).rejects.toThrow(UnprocessableEntityException);
    expect(createForStudent).not.toHaveBeenCalled();
  });
});
