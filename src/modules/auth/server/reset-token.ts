import jwt from 'jsonwebtoken';

import { businessRules } from '@/modules/app/business-rules';

export const signResetToken = (email: string, resetToken: string) =>
  jwt.sign(
    {
      email,
      exp: Math.round(Date.now() / 1000) + 60 * 60 * businessRules.passwordResetTokenValidityHours.value,
      resetToken,
    },
    process.env.NEXTAUTH_SECRET as string
  );
