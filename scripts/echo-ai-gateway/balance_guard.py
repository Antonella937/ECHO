"""Prepaid balance protection, checked before each paid dispatch."""
from decimal import Decimal, InvalidOperation, ROUND_FLOOR
import time

class BalanceGuard:
    def __init__(self,floor_micros,clock=time.time):
        if type(floor_micros) is not int or not 0<floor_micros<=100_000_000_000:
            raise ValueError("INVALID_BALANCE_FLOOR")
        self.floor=floor_micros;self.clock=clock
        self.snapshot=None;self.reason=None
    def allow(self,provider,reserve):
        try:
            raw=provider.balance()
            if raw["billingMode"]!="PREPAID" or type(raw["balanceAmount"]) not in (int,float,str):
                raise ValueError("UNSUPPORTED_BILLING_MODE")
            n=Decimal(str(raw["balanceAmount"]))
            if not n.is_finite():raise ValueError("INVALID_BALANCE")
            micros=int((n*1_000_000).to_integral_value(rounding=ROUND_FLOOR))
            self.snapshot={"balance_usd_micros":micros,"checked_at":self.clock(),"billing_mode":"PREPAID"}
        except Exception:
            self.reason="BALANCE_UNCONFIRMED";self.snapshot=None;return False
        if micros-reserve<self.floor:
            self.reason="BALANCE_PROTECTED";return False
        self.reason=None;return True
    def status(self):
        return {"floor_usd_micros":self.floor,"last_read":self.snapshot,"reason":self.reason}
