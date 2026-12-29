using UnityEngine;
using UnityEngine.InputSystem;

namespace VirtualO
{
    /// <summary>
    /// Minimal first-person walker: WASD or arrows, mouse look, gravity and jump, with the
    /// speed and blocking read from the bundle's terrain class under the player. It uses the
    /// Input System package; the project does not use the legacy Input Manager.
    /// </summary>
    [RequireComponent(typeof(CharacterController))]
    public class FirstPersonWalker : MonoBehaviour
    {
        public BundleWorld world;
        public Camera view;
        public float mouseSensitivity = 2f;
        public float gravity = -20f;
        public float jumpHeight = 0.9f;
        public float fallbackSpeed = 4.5f;
        public float probeDistance = 0.7f;
        public float startYaw = 180f;

        [Tooltip("Temporary multiplier for play-testing; set to 1 for final speeds.")]
        public float speedMultiplier = 5f;

        CharacterController controller;
        float yaw;
        float pitch;
        float verticalSpeed;
        bool cursorLocked = true;

        void Awake() => controller = GetComponent<CharacterController>();

        void Start()
        {
            yaw = startYaw;
            SetCursorLocked(true);
            if (world != null) world.Cache();
        }

        void Update()
        {
            var keyboard = Keyboard.current;
            var mouse = Mouse.current;

            if (keyboard != null && keyboard.escapeKey.wasPressedThisFrame) SetCursorLocked(!cursorLocked);
            if (cursorLocked && mouse != null)
            {
                // Mouse.delta is in pixels; 0.1 matches the legacy "Mouse X" sensitivity.
                var delta = mouse.delta.ReadValue() * 0.1f;
                yaw += delta.x * mouseSensitivity;
                pitch = Mathf.Clamp(pitch - delta.y * mouseSensitivity, -85f, 85f);
            }
            transform.rotation = Quaternion.Euler(0f, yaw, 0f);
            if (view != null) view.transform.localRotation = Quaternion.Euler(pitch, 0f, 0f);

            var input = MoveInput(keyboard);
            if (input.sqrMagnitude > 1f) input = input.normalized;
            var direction = transform.forward * input.y + transform.right * input.x;

            var speed = SpeedAt(transform.position) * speedMultiplier;
            var target = transform.position + direction.normalized * probeDistance;
            // Only block when the cell underfoot is passable; allow an escape speed out of
            // blocked cells even when the probe (ahead) still lands in a blocked cell.
            var underfootBlocked = world != null && world.IsBlocked(transform.position);
            if (speed > 0f && !underfootBlocked && !IsWalkable(target)) speed = 0f;

            if (controller.isGrounded)
            {
                if (verticalSpeed < 0f) verticalSpeed = -2f;
                if (keyboard != null && keyboard.spaceKey.wasPressedThisFrame)
                    verticalSpeed = Mathf.Sqrt(jumpHeight * -2f * gravity);
            }
            else
            {
                verticalSpeed += gravity * Time.deltaTime;
            }

            var motion = direction * (speed * Time.deltaTime) + Vector3.up * (verticalSpeed * Time.deltaTime);
            controller.Move(motion);
        }

        static Vector2 MoveInput(Keyboard keyboard)
        {
            if (keyboard == null) return Vector2.zero;
            var input = Vector2.zero;
            if (keyboard.wKey.isPressed || keyboard.upArrowKey.isPressed) input.y += 1f;
            if (keyboard.sKey.isPressed || keyboard.downArrowKey.isPressed) input.y -= 1f;
            if (keyboard.dKey.isPressed || keyboard.rightArrowKey.isPressed) input.x += 1f;
            if (keyboard.aKey.isPressed || keyboard.leftArrowKey.isPressed) input.x -= 1f;
            return input;
        }

        float SpeedAt(Vector3 position)
        {
            if (world == null) return fallbackSpeed;
            // Forbidden areas are blocked by a separate mask, independent of the terrain
            // class underneath, and share the same escape speed as blocked terrain.
            if (world.IsForbidden(position)) return 1.0f;
            var rule = TerrainClassRules.For(world.ClassNameAt(position));
            // Keep a small escape speed inside blocked cells so the player can walk out.
            if (rule.Blocked) return 1.0f;
            return rule.Speed;
        }

        bool IsWalkable(Vector3 position) => world == null || world.IsWalkable(position);

        void OnGUI()
        {
            if (world == null) return;
            var className = world.ClassNameAt(transform.position);
            var forbidden = world.IsForbidden(transform.position);
            var baseSpeed = TerrainClassRules.For(className);
            // Blocked cells and forbidden areas keep the small escape speed that SpeedAt returns.
            var blocked = forbidden || baseSpeed.Blocked;
            var speed = (blocked ? 1f : baseSpeed.Speed) * speedMultiplier;
            var material = forbidden ? $"forbidden area ({className})" : className;
            var rect = new Rect(10f, 10f, 320f, 60f);
            GUI.Box(rect, "");
            GUI.Label(new Rect(16f, 14f, 300f, 20f), $"Material: {material}");
            GUI.Label(new Rect(16f, 34f, 300f, 20f),
                $"Speed: {speed:0.0} m/s (base {(blocked ? 1f : baseSpeed.Speed):0.0}, x{speedMultiplier:0.##})");
        }

        void SetCursorLocked(bool locked)
        {
            cursorLocked = locked;
            Cursor.lockState = locked ? CursorLockMode.Locked : CursorLockMode.None;
            Cursor.visible = !locked;
        }
    }
}
