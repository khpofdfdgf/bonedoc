package vn.bonedoc.twa;

import com.google.androidbrowserhelper.locationdelegation.LocationDelegationExtraCommandHandler;

/**
 * Cầu nối cho Trusted Web Activity: thông báo đẩy của trang web hiện bằng thông báo Android
 * (DelegationService có sẵn lo phần thông báo), thêm vị trí (GPS) của máy cho trang web.
 */
public class DelegationService extends com.google.androidbrowserhelper.trusted.DelegationService {
    @Override
    public void onCreate() {
        super.onCreate();
        registerExtraCommandHandler(new LocationDelegationExtraCommandHandler());
    }
}