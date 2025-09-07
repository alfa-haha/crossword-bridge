/**
 * OAuth Callback Handler for NYT Crossword Sync
 * Handles Dropbox OAuth 2.0 with PKCE authorization callback
 */

class OAuthCallbackHandler {
    constructor() {
        this.urlParams = new URLSearchParams(window.location.search);
        this.extensionId = null;
        this.timeoutId = null;
        
        // Initialize immediately when page loads
        this.init();
    }

    /**
     * Initialize the callback handler
     */
    async init() {
        console.log('OAuth callback handler initializing...');
        
        // Set up timeout for the entire process (30 seconds)
        this.timeoutId = setTimeout(() => {
            this.showError('TIMEOUT', 'Authorization process timed out. Please try again.');
        }, 30000);

        try {
            // Step 1: Validate authorization parameters
            await this.updateProgress(1, 'Validating authorization...');
            await this.delay(800);
            
            const authData = this.parseAuthorizationData();
            
            if (authData.error) {
                throw new Error(authData.error_description || authData.error);
            }

            if (!authData.code || !authData.state) {
                throw new Error('Missing required authorization parameters');
            }

            // Step 2: Verify PKCE state and communicate with extension
            await this.updateProgress(2, 'Securing connection...');
            await this.delay(800);

            await this.communicateWithExtension(authData);

            // Step 3: Complete setup
            await this.updateProgress(3, 'Completing setup...');
            await this.delay(500);

            this.showSuccess();

        } catch (error) {
            console.error('Authorization failed:', error);
            this.showError('AUTH_FAILED', error.message);
        } finally {
            if (this.timeoutId) {
                clearTimeout(this.timeoutId);
            }
        }
    }

    /**
     * Parse authorization data from URL parameters
     */
    parseAuthorizationData() {
        const code = this.urlParams.get('code');
        const state = this.urlParams.get('state');
        const error = this.urlParams.get('error');
        const errorDescription = this.urlParams.get('error_description');

        console.log('Authorization data:', { 
            hasCode: !!code, 
            hasState: !!state, 
            error, 
            errorDescription 
        });

        return {
            code,
            state,
            error,
            error_description: errorDescription
        };
    }

    /**
     * Communicate authorization data to Chrome extension
     */
    async communicateWithExtension(authData) {
        return new Promise((resolve, reject) => {
            // Try multiple communication methods
            
            // Method 1: PostMessage to opener (chrome.identity.launchWebAuthFlow)
            if (window.opener) {
                console.log('Communicating via window.opener...');
                try {
                    window.opener.postMessage({
                        type: 'DROPBOX_AUTH_SUCCESS',
                        data: authData
                    }, '*');
                    
                    // Wait a moment for the extension to process
                    setTimeout(() => {
                        console.log('Authorization data sent to extension via opener');
                        resolve();
                    }, 1000);
                    return;
                } catch (error) {
                    console.warn('PostMessage via opener failed:', error);
                }
            }

            // Method 2: Try to communicate via chrome.runtime if available
            if (typeof chrome !== 'undefined' && chrome.runtime) {
                try {
                    // This might work if the page is loaded in extension context
                    chrome.runtime.sendMessage({
                        type: 'DROPBOX_AUTH_CALLBACK',
                        data: authData
                    }, (response) => {
                        if (chrome.runtime.lastError) {
                            console.warn('Chrome runtime message failed:', chrome.runtime.lastError);
                            // Fall back to localStorage method
                            this.fallbackToLocalStorage(authData);
                            resolve();
                        } else {
                            console.log('Authorization data sent via chrome.runtime');
                            resolve();
                        }
                    });
                    return;
                } catch (error) {
                    console.warn('Chrome runtime communication failed:', error);
                }
            }

            // Method 3: Fallback to localStorage + close window
            console.log('Using localStorage fallback...');
            this.fallbackToLocalStorage(authData);
            resolve();
        });
    }

    /**
     * Fallback method: Store auth data in localStorage and close window
     */
    fallbackToLocalStorage(authData) {
        try {
            // Store the auth data with timestamp
            const authResult = {
                ...authData,
                timestamp: Date.now(),
                success: true
            };

            // Use a specific key that the extension can monitor
            localStorage.setItem('dropbox_auth_result', JSON.stringify(authResult));
            
            console.log('Authorization data stored in localStorage');
            
            // Close the window after a short delay
            setTimeout(() => {
                if (window.opener) {
                    window.close();
                }
            }, 2000);
            
        } catch (error) {
            console.error('Failed to store auth data in localStorage:', error);
        }
    }

    /**
     * Update progress visual indicator
     */
    async updateProgress(step, message) {
        // Update active step
        document.querySelectorAll('.step').forEach((el, index) => {
            if (index + 1 <= step) {
                el.classList.add('active');
            }
        });

        // Update step text for current step
        const currentStep = document.getElementById(`step${step}`);
        if (currentStep) {
            const stepText = currentStep.querySelector('.step-text');
            if (stepText) {
                stepText.textContent = message;
            }
        }

        console.log(`Progress Step ${step}: ${message}`);
    }

    /**
     * Show success state
     */
    showSuccess() {
        console.log('Authorization successful!');
        
        this.hideElement('loadingSection');
        this.showElement('successSection');

        // Set up close button
        const closeButton = document.getElementById('closeButton');
        if (closeButton) {
            closeButton.addEventListener('click', () => {
                this.closeWindow();
            });
        }

        // Auto-close after 10 seconds if opened by extension
        if (window.opener) {
            setTimeout(() => {
                this.closeWindow();
            }, 10000);
        }
    }

    /**
     * Show error state
     */
    showError(errorCode, errorMessage) {
        console.error(`Authorization error [${errorCode}]:`, errorMessage);
        
        this.hideElement('loadingSection');
        this.showElement('errorSection');

        // Update error message
        const errorMessageEl = document.getElementById('errorMessage');
        if (errorMessageEl) {
            errorMessageEl.textContent = this.getUserFriendlyErrorMessage(errorCode, errorMessage);
        }

        // Set up retry button
        const retryButton = document.getElementById('retryButton');
        if (retryButton) {
            retryButton.addEventListener('click', () => {
                this.retryAuthorization();
            });
        }

        // Store error in localStorage for extension to handle
        try {
            const errorResult = {
                success: false,
                error: errorCode,
                error_description: errorMessage,
                timestamp: Date.now()
            };
            localStorage.setItem('dropbox_auth_result', JSON.stringify(errorResult));
        } catch (error) {
            console.warn('Failed to store error in localStorage:', error);
        }
    }

    /**
     * Get user-friendly error message
     */
    getUserFriendlyErrorMessage(errorCode, originalMessage) {
        const errorMessages = {
            'TIMEOUT': 'The authorization process took too long. Please try connecting again.',
            'AUTH_FAILED': 'Unable to complete authorization. Please ensure you granted permission to the application.',
            'access_denied': 'You declined to authorize the application. Please try again and click "Allow" to connect your Dropbox.',
            'invalid_request': 'There was a problem with the authorization request. Please try connecting again.',
            'server_error': 'Dropbox is temporarily unavailable. Please try again in a few moments.',
            'temporarily_unavailable': 'Dropbox authorization is temporarily unavailable. Please try again later.'
        };

        return errorMessages[errorCode] || 
               errorMessages[originalMessage] || 
               `Authorization failed: ${originalMessage || 'Unknown error'}. Please try connecting again.`;
    }

    /**
     * Retry authorization by redirecting back to extension
     */
    retryAuthorization() {
        if (window.opener) {
            window.opener.focus();
            window.close();
        } else {
            // Clear any stored error results
            try {
                localStorage.removeItem('dropbox_auth_result');
            } catch (error) {
                console.warn('Failed to clear localStorage:', error);
            }
            
            // Show message to user
            alert('Please go back to the NYT Crossword Sync settings and try connecting to Dropbox again.');
        }
    }

    /**
     * Close the authorization window
     */
    closeWindow() {
        if (window.opener) {
            window.opener.focus();
            window.close();
        } else {
            // If not opened by extension, show guidance
            const successSection = document.getElementById('successSection');
            if (successSection) {
                const details = successSection.querySelector('.success-details');
                if (details) {
                    details.innerHTML = `
                        <p><strong>Next steps:</strong></p>
                        <ul>
                            <li>This window will remain open for your reference</li>
                            <li>Go back to the NYT Crossword Sync extension settings</li>
                            <li>Your Dropbox connection should now show as "Connected"</li>
                            <li>New crossword puzzles will automatically sync to your Dropbox</li>
                        </ul>
                    `;
                }
            }
            
            // Hide the close button since we can't actually close
            const closeButton = document.getElementById('closeButton');
            if (closeButton) {
                closeButton.style.display = 'none';
            }
        }
    }

    /**
     * Utility: Hide element
     */
    hideElement(elementId) {
        const element = document.getElementById(elementId);
        if (element) {
            element.classList.add('hidden');
        }
    }

    /**
     * Utility: Show element
     */
    showElement(elementId) {
        const element = document.getElementById(elementId);
        if (element) {
            element.classList.remove('hidden');
        }
    }

    /**
     * Utility: Delay execution
     */
    delay(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }
}

// Initialize when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
    new OAuthCallbackHandler();
});

// Also initialize immediately if DOM is already ready
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
        new OAuthCallbackHandler();
    });
} else {
    new OAuthCallbackHandler();
}

// Global error handling for unexpected errors
window.addEventListener('error', (event) => {
    console.error('Unexpected error in OAuth callback:', event.error);
    
    // If we don't have an active callback handler, create a minimal error display
    if (!window.callbackHandler) {
        const errorSection = document.getElementById('errorSection');
        const loadingSection = document.getElementById('loadingSection');
        const errorMessage = document.getElementById('errorMessage');
        
        if (loadingSection) loadingSection.classList.add('hidden');
        if (errorSection) errorSection.classList.remove('hidden');
        if (errorMessage) {
            errorMessage.textContent = 'An unexpected error occurred. Please try connecting to Dropbox again from the extension settings.';
        }
        
        // Store error in localStorage
        try {
            const errorResult = {
                success: false,
                error: 'UNEXPECTED_ERROR',
                error_description: event.error?.message || 'Unexpected JavaScript error',
                timestamp: Date.now()
            };
            localStorage.setItem('dropbox_auth_result', JSON.stringify(errorResult));
        } catch (storageError) {
            console.warn('Could not store error in localStorage:', storageError);
        }
    }
});

// Handle unhandled promise rejections
window.addEventListener('unhandledrejection', (event) => {
    console.error('Unhandled promise rejection in OAuth callback:', event.reason);
    
    // Prevent the default handling (which would log to console)
    event.preventDefault();
    
    // If we have an active callback handler, let it handle the error
    if (window.callbackHandler) {
        window.callbackHandler.showError('PROMISE_REJECTION', event.reason?.message || 'Authorization process failed unexpectedly');
    }
});

// Handle page unload - clear any timeouts
window.addEventListener('beforeunload', () => {
    if (window.callbackHandler && window.callbackHandler.timeoutId) {
        clearTimeout(window.callbackHandler.timeoutId);
    }
});

// Debug logging for development
console.log('🔧 OAuth Callback Debug Info:');
console.log('📍 Current URL:', window.location.href);
console.log('📋 URL Parameters:', Object.fromEntries(new URLSearchParams(window.location.search)));
console.log('🌐 User Agent:', navigator.userAgent);
console.log('📱 Screen Size:', `${screen.width}x${screen.height}`);
console.log('🔍 Window Opener:', !!window.opener);

// Expose handler and utilities for debugging
window.OAuthCallbackHandler = OAuthCallbackHandler;
window.debugOAuth = {
    // Test different error scenarios
    testError: (errorType, message) => {
        if (window.callbackHandler) {
            window.callbackHandler.showError(errorType, message);
        }
    },
    
    // Test success scenario
    testSuccess: () => {
        if (window.callbackHandler) {
            window.callbackHandler.showSuccess();
        }
    },
    
    // Check localStorage
    checkStorage: () => {
        try {
            const result = localStorage.getItem('dropbox_auth_result');
            return result ? JSON.parse(result) : null;
        } catch (error) {
            console.error('Error reading localStorage:', error);
            return null;
        }
    },
    
    // Clear test data
    clearStorage: () => {
        try {
            localStorage.removeItem('dropbox_auth_result');
            console.log('✅ Cleared dropbox_auth_result from localStorage');
        } catch (error) {
            console.error('❌ Error clearing localStorage:', error);
        }
    }
};