use tauri::command;

#[cfg(target_os = "android")]
use std::os::android::ffi::JNIEnv;

#[command]
pub fn check_manage_external_storage() -> Result<bool, String> {
    #[cfg(target_os = "android")]
    {
        let env = unsafe { JNIEnv::from_raw(ndk_context::android_context().vm().cast()) }
            .map_err(|e| format!("Failed to get JNIEnv: {}", e))?;

        let activity = ndk_context::android_context().context().cast();
        let env = env;

        // Get the Environment class
        let env_class = env
            .find_class("android/os/Environment")
            .map_err(|e| format!("Failed to find Environment class: {}", e))?;

        // Call isExternalStorageManager()
        let is_manager = env
            .call_static_method(
                env_class,
                "isExternalStorageManager",
                "()Z",
                &[activity.into()],
            )
            .map_err(|e| format!("Failed to call isExternalStorageManager: {}", e))?;

        Ok(is_manager.z().unwrap_or(false))
    }
    #[cfg(not(target_os = "android"))]
    {
        // On non-Android platforms, always return true (not needed)
        Ok(true)
    }
}

#[command]
pub fn request_manage_external_storage() -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        use jni::objects::{JClass, JObject};
        use jni::sys::jint;

        let env = unsafe { JNIEnv::from_raw(ndk_context::android_context().vm().cast()) }
            .map_err(|e| format!("Failed to get JNIEnv: {}", e))?;

        let activity = ndk_context::android_context().context().cast();

        // Create the intent for ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION
        let intent_class = env
            .find_class("android/content/Intent")
            .map_err(|e| format!("Failed to find Intent class: {}", e))?;

        let action = env
            .new_string("android.settings.MANAGE_APP_ALL_FILES_ACCESS_PERMISSION")
            .map_err(|e| format!("Failed to create action string: {}", e))?;

        let intent = env
            .new_object(
                intent_class,
                "(Ljava/lang/String;)V",
                &[action.into()],
            )
            .map_err(|e| format!("Failed to create Intent: {}", e))?;

        // Set the data URI to the package
        let uri_class = env
            .find_class("android/net/Uri")
            .map_err(|e| format!("Failed to find Uri class: {}", e))?;

        let package_name = env
            .new_string("package:com.mohit.snapfind")
            .map_err(|e| format!("Failed to create package string: {}", e))?;

        let uri = env
            .call_static_method(
                uri_class,
                "parse",
                "(Ljava/lang/String;)Landroid/net/Uri;",
                &[package_name.into()],
            )
            .map_err(|e| format!("Failed to parse URI: {}", e))?;

        env.call_method(
            &intent,
            "setData",
            "(Landroid/net/Uri;)Landroid/content/Intent;",
            &[uri],
        )
        .map_err(|e| format!("Failed to set data on intent: {}", e))?;

        // Add FLAG_ACTIVITY_NEW_TASK
        let intent_class = env
            .find_class("android/content/Intent")
            .map_err(|e| format!("Failed to find Intent class: {}", e))?;

        let flags = env
            .get_static_field(intent_class, "FLAG_ACTIVITY_NEW_TASK", "I")
            .map_err(|e| format!("Failed to get FLAG_ACTIVITY_NEW_TASK: {}", e))?;

        env.call_method(
            &intent,
            "addFlags",
            "(I)V",
            &[flags],
        )
        .map_err(|e| format!("Failed to add flags to intent: {}", e))?;

        // Start the activity
        env.call_method(
            &activity,
            "startActivity",
            "(Landroid/content/Intent;)V",
            &[intent.into()],
        )
        .map_err(|e| format!("Failed to start activity: {}", e))?;

        Ok(())
    }
    #[cfg(not(target_os = "android"))]
    {
        Ok(())
    }
}